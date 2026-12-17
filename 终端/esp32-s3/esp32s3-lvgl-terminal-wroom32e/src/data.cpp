#include "data.h"
#include "lvgl.h"
#include "ui/src/ui.h"
#include <HTTPClient.h>
#include <ArduinoJson.h>

struct tm timeinfo;

// 心知天气 API 配置
// 用 HTTP 而非 HTTPS：ESP32(WROOM-32E 无PSRAM) 对心知天气 TLS 握手失败(httpCode=-1)，
// 且心知天气 HTTP 接口实测可用，省去 TLS 后稳定且省内存
String url = "http://api.seniverse.com/v3/weather/now.json";
String key = "Sq9D2GX9Rie6Gljzv";
String locations = "深圳";
String language = "zh-Hans";
String unit = "c";

String url_2 = "http://api.seniverse.com/v3/weather/daily.json";
String start = "0";
String days = "3";
#define get_days 3

String city,temp,text,humi,last_update;
String data,date,text_day,low,high,precip;
String week_weather[7]={"周日","周一","周二","周三","周四","周五","周六"};

static bool ntpSynced = false;

void weather_get(void)
{
    // 诊断：DNS 解析 + 剩余堆，确认是网络问题还是内存问题
    IPAddress apiIp;
    int dnsRes = WiFi.hostByName("api.seniverse.com", apiIp);
    Serial.printf("[DATA] dns seniverse res=%d ip=%s freeHeap=%d\r\n",
                  dnsRes, apiIp.toString().c_str(), ESP.getFreeHeap());

    // location 中文必须 URL 编码，否则 HTTP 请求行非法导致连接被拒
    String loc = "%E6%B7%B1%E5%9C%B3";  // 深圳

    String response, response_2;
    int httpCode, httpCode2;

    // ===== 请求1：实况天气（串行，避免两个并发 TLS 连接抢内存）=====
    {
        HTTPClient http;
        http.setTimeout(15000);
        String reqNow = url+"?key="+key+"&location="+loc+"&language="+language+"&unit="+unit;
        if (!http.begin(reqNow))
        {
            Serial.println("[DATA] weather now begin failed");
            return;
        }
        httpCode = http.GET();
        Serial.printf("[DATA] weather now httpCode=%d\r\n", httpCode);
        if (httpCode == 200) response = http.getString();
        http.end();
    }

    // ===== 请求2：预报天气（等第一个 TLS 连接彻底释放后再建）=====
    {
        HTTPClient http2;
        http2.setTimeout(15000);
        String reqDay = url_2+"?key="+key+"&location="+loc+"&language="+language+"&unit="+unit+"&start="+start+"&days="+days;
        if (!http2.begin(reqDay))
        {
            Serial.println("[DATA] weather daily begin failed");
            return;
        }
        httpCode2 = http2.GET();
        Serial.printf("[DATA] weather daily httpCode=%d\r\n", httpCode2);
        if (httpCode2 == 200) response_2 = http2.getString();
        http2.end();
    }

    Serial.printf("[DATA] weather httpCode=%d,%d freeHeap=%d\r\n", httpCode, httpCode2, ESP.getFreeHeap());

    if (httpCode != 200 || httpCode2 != 200)
    {
        Serial.println("[DATA] weather GET failed, skip update");
        return;
    }
    Serial.printf("[DATA] weather respLen=%d,%d\r\n", response.length(), response_2.length());

    DynamicJsonDocument doc(2048);
    DynamicJsonDocument doc_2(4096);

    DeserializationError err1 = deserializeJson(doc, response);
    DeserializationError err2 = deserializeJson(doc_2, response_2);
    if (err1 || err2)
    {
        Serial.printf("[DATA] weather json err=%s / %s\r\n", err1.c_str(), err2.c_str());
        return;
    }

    city = doc["results"][0]["location"]["name"].as<String>();
    temp = doc["results"][0]["now"]["temperature"].as<String>();
    text = doc["results"][0]["now"]["text"].as<String>();
    humi = doc["results"][0]["now"]["humidity"].as<String>();
    last_update = doc["results"][0]["last_update"].as<String>();

    text_day = doc_2["results"][0]["daily"][1]["text_day"].as<String>();
    low = doc_2["results"][0]["daily"][1]["low"].as<String>();
    high = doc_2["results"][0]["daily"][1]["high"].as<String>();
    precip = doc_2["results"][0]["daily"][1]["precip"].as<String>();

    data = "\0";
    for(int i = 0; i < get_days; ++i)
    {
        if(i == 0)date = "今天";
        else date = week_weather[(timeinfo.tm_wday+i<=6) ? (timeinfo.tm_wday+i) : (timeinfo.tm_wday+i-7)];
        data +=
        date+
        " "+doc_2["results"][0]["daily"][i]["text_day"].as<String>()+
        " 温度:"+doc_2["results"][0]["daily"][i]["low"].as<String>()+
        "~"+doc_2["results"][0]["daily"][i]["high"].as<String>()+
        " 降水:"+doc_2["results"][0]["daily"][i]["precip"].as<String>()+
        "\n";
    }

    lv_label_set_text_fmt( ui_LabelLocation, "地点:%s", city.c_str());
    lv_label_set_text_fmt( ui_LabelTemp, "温度:%s度", temp.c_str());
    lv_label_set_text_fmt( ui_LabelCode, "天气:%s", text.c_str());
    lv_label_set_text_fmt( ui_LabelUpdateTime, "上次更新时间:%s", last_update.c_str());

    lv_label_set_text_fmt( ui_LabelTomorrowCode, "明天%s,天气%s,温度%s~%s度,降水概率%s",
                            week_weather[(timeinfo.tm_wday+1<=6) ? (timeinfo.tm_wday+1) : (timeinfo.tm_wday+1-7)],
                            text_day.c_str(), low.c_str(), high.c_str(), precip.c_str());
    lv_roller_set_options( ui_RollerFuture, data.c_str(), LV_ROLLER_MODE_NORMAL );

    Serial.printf("[DATA] weather updated: %s %sC %s\r\n", city.c_str(), temp.c_str(), text.c_str());
}

void time_get()
{
    configTime(28800, 0,"ntp1.aliyun.com","ntp2.aliyun.com", "ntp3.aliyun.com");  //阿里云服务器
    Serial.println("[DATA] NTP configTime called");
}

void data_update()
{
    // 时间：NTP 同步成功后刷新
    if(Data.time_flag)
    {
        if(getLocalTime(&timeinfo))
        {
            if(!ntpSynced)
            {
                ntpSynced = true;
                Serial.printf("[DATA] NTP synced %04d-%02d-%02d %02d:%02d:%02d\r\n",
                              timeinfo.tm_year+1900, timeinfo.tm_mon+1, timeinfo.tm_mday,
                              timeinfo.tm_hour, timeinfo.tm_min, timeinfo.tm_sec);
            }
            const char* week[7]={"星期日","星期一","星期二","星期三","星期四","星期五","星期六"};
            lv_label_set_text_fmt(ui_LabelTime1,"%02d:%02d:%02d",timeinfo.tm_hour,timeinfo.tm_min,timeinfo.tm_sec);
            lv_label_set_text_fmt(ui_LabelTime2,"%d/%02d/%02d %s",timeinfo.tm_year+1900,timeinfo.tm_mon+1,timeinfo.tm_mday,week[timeinfo.tm_wday]);

            lv_calendar_set_today_date(ui_Calendar,timeinfo.tm_year+1900,timeinfo.tm_mon+1,timeinfo.tm_mday);
            lv_calendar_set_showed_date(ui_Calendar,timeinfo.tm_year+1900,timeinfo.tm_mon+1);
        }
        else
        {
            static unsigned long lastNtpLog = 0;
            if(millis() - lastNtpLog > 15000)
            {
                Serial.println("[DATA] NTP pending...");
                lastNtpLog = millis();
            }
        }
    }

    // 天气：独立于 NTP 同步结果，连上网就拉一次
    if(Data.weather_flag)
    {
        Serial.println("[DATA] weather update triggered");
        weather_get();
        Data.weather_flag = 0;
    }
}
