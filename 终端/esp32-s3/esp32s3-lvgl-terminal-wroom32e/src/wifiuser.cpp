#include "wifiuser.h"
#include "lvgl.h"
#include "ui/src/ui.h"
#include "data.h"
#include <WiFi.h>
#include <Preferences.h>

// 自动连接：把成功连过的 WiFi 凭据存到 NVS（断电不丢）
static void WiFi_saveCredential(const char* ssid, const char* pass)
{
    Preferences prefs;
    if (prefs.begin("wificfg", false))
    {
        prefs.putString("ssid", ssid);
        prefs.putString("pass", pass);
        prefs.end();
        Serial.printf("[WIFI] credential saved ssid='%s'\r\n", ssid);
    }
}

void WiFi_update() 
{    
    if(Set.WiFi_connect_flag)
    {
        WiFi_connect();
        Set.WiFi_connect_flag = 0;
    }
    else
    {
        // 修复加载的组件在连接完成后会残留文件问题
        if(!lv_obj_has_flag(ui_SpinnerWiFi, LV_OBJ_FLAG_HIDDEN))
        {
            lv_obj_add_flag(ui_SpinnerWiFi, LV_OBJ_FLAG_HIDDEN);
        }
        lv_obj_invalidate(ui_SpinnerWiFi);
        lv_obj_invalidate(lv_obj_get_parent(ui_SpinnerWiFi));
        vTaskDelay(200 / portTICK_PERIOD_MS);
    }
    
    if(Set.WiFi_connect_stauts || WiFi.status() == WL_CONNECTED)
    {
        // 修复连接状态中文显示乱码问题
        lv_label_set_text_fmt(ui_LabelWiFiState, "已连接 %s", WiFi.SSID().c_str());
        lv_obj_add_state(ui_SwitchWiFi, LV_STATE_CHECKED);
        lv_textarea_set_text(ui_TextAreaXiaozhiQuestion, "你能做什么？");
        lv_textarea_set_text(ui_TextAreaXiaoZhiAnswer,
                         "我可以回答各种问题，提供建议，帮助解决问题，生成代码示例，进行翻译，进行文本分析，以及执行各种其他任务。无论是关于编程、学术、日常生活还是其他领域的问题，我都会尽力提供帮助和支持。");
        lv_obj_clear_state(ui_SwitchXiaoZhiSpeak, LV_STATE_DISABLED);
    }
    else
    {
        lv_label_set_text(ui_LabelWiFiState,"未连接");
        if(lv_obj_has_state(ui_SwitchWiFi, LV_STATE_CHECKED))
        {
            lv_obj_clear_state(ui_SwitchWiFi, LV_STATE_CHECKED);
        }
        lv_textarea_set_text(ui_TextAreaXiaozhiQuestion, "请连接WiFi后使用小智功能哦~");
        lv_textarea_set_text(ui_TextAreaXiaoZhiAnswer, "请连接WiFi后使用小智功能哦~");
        lv_obj_add_state(ui_SwitchXiaoZhiSpeak, LV_STATE_DISABLED);
    }

    if(Set.WiFi_button_flag == 1)
    {
        Serial.printf("[WIFI] scan triggered by UI switch\r\n");
        lv_roller_set_options(ui_RollerWiFi, "正在扫描附近WiFi...\n", LV_ROLLER_MODE_NORMAL);
        WiFi_scan();
        Set.WiFi_button_flag = 0;
    }
    else
    {
        lv_roller_set_options(ui_RollerWiFi, Set.WiFi_scan_all.c_str(), LV_ROLLER_MODE_NORMAL);
    }
}

void WiFi_scan()
{
    WiFi.mode(WIFI_STA);  // 确保扫描前处于 STA 模式（射频开启）
    // 扫描可能因为 WiFi 正在连接/上次扫描未结束而返回 WIFI_SCAN_FAILED(-1/-2)，
    // 延时后重试，避免界面显示空列表
    int n = WIFI_SCAN_FAILED;
    for (int attempt = 0; attempt < 4; ++attempt)
    {
        n = WiFi.scanNetworks();
        if (n >= 0) break;
        Serial.printf("[WIFI] scan attempt %d failed (%d), retry\r\n", attempt, n);
        vTaskDelay(500 / portTICK_PERIOD_MS);
    }
    Serial.printf("[WIFI] scan found %d networks\r\n", n);
    if (n < 0)
    {
        Set.WiFi_scan_all = "扫描失败，请重试\n";
        return;
    }
    if (n == 0) 
    {
        Set.WiFi_scan_all = "附近无可用WiFi\n";
    } 
    else
    {
        Set.WiFi_scan_all = "";  // 每次扫描先清空，避免重复累加
        for (int i = 0; i < n; ++i)
        {
            Set.WiFi_scan_one = WiFi.SSID(i) + "\n";
            Set.WiFi_scan_all += Set.WiFi_scan_one;
        }
        // 修复WiFi列表第一项没有读取到的问题
        strcpy(Set.WiFi_name, WiFi.SSID(0).c_str());
    }
    // 不要在这里调用 WiFi_init()：它会用无参数 begin() 触发旧凭据连接并阻塞 5 秒，
    // 干扰扫描结果刷新。连接只由 WiFi_connect() 在用户输入密码后发起。
}

void WiFi_connect()
{
    // 只做温和清理：断开当前连接但不关闭射频(wifioff=false)、不擦除 NVS。
    // 之前的 disconnect(true,true)+eraseAP() 会关掉 WiFi 射频并重置驱动，
    // 导致之后连扫描都做不了——不要再那样做。
    WiFi.mode(WIFI_STA);
    WiFi.disconnect(false, false);
    delay(100);
    WiFi.setAutoReconnect(true);

    Serial.printf("[WIFI] begin ssid='%s' pass='%s'\r\n", Set.WiFi_name, Set.WiFi_password);
    WiFi.begin(Set.WiFi_name, Set.WiFi_password);

    // 延长到 30 秒（原 5 秒太短，常被误判失败）
    const int timeout = 300;
    Set.WiFi_connect_stauts = 0;
    int lastStatus = -1;
    for(int i = 0; i < timeout; ++i)
    {
        uint32_t connect_status = WiFi.status();
        if((int)connect_status != lastStatus)
        {
            Serial.printf("[WIFI] t=%d.%ds status=%d\r\n", i/10, i%10, connect_status);
            lastStatus = connect_status;
        }
        if(connect_status == WL_CONNECTED)
        {
            Serial.printf("[WIFI] CONNECTED ip=%s\r\n", WiFi.localIP().toString().c_str());
            Set.WiFi_connect_stauts = 1;
            break;
        }
        vTaskDelay(100 / portTICK_PERIOD_MS);
    }
    Serial.printf("[WIFI] connect result=%d finalStatus=%d\r\n", Set.WiFi_connect_stauts, WiFi.status());
    if(Set.WiFi_connect_stauts)
    {
        // 连接成功：保存凭据到 NVS，供开机自动连接使用
        WiFi_saveCredential(Set.WiFi_name, Set.WiFi_password);
        if(!Data.time_flag){time_get();Data.time_flag = 1;}
        if(!Data.weather_flag)Data.weather_flag = 1;

        lv_obj_add_state(ui_SwitchWiFi, LV_STATE_CHECKED);
        lv_textarea_set_text(ui_TextAreaXiaozhiQuestion, "你能做什么？");
        lv_textarea_set_text(ui_TextAreaXiaoZhiAnswer,
                         "我可以回答各种问题，提供建议，帮助解决问题，生成代码示例，进行翻译，进行文本分析，以及执行各种其他任务。无论是关于编程、学术、日常生活还是其他领域的问题，我都会尽力提供帮助和支持。");
        lv_obj_clear_state(ui_SwitchXiaoZhiSpeak, LV_STATE_DISABLED);
    }
    else
    {
        if(lv_obj_has_state(ui_SwitchWiFi, LV_STATE_CHECKED))
        {
            lv_obj_clear_state(ui_SwitchWiFi, LV_STATE_CHECKED);
        }
        lv_textarea_set_text(ui_TextAreaXiaozhiQuestion, "请连接WiFi后使用小智功能哦~");
        lv_textarea_set_text(ui_TextAreaXiaoZhiAnswer, "请连接WiFi后使用小智功能哦~");
        lv_obj_add_state(ui_SwitchXiaoZhiSpeak, LV_STATE_DISABLED);
    }
}

void WiFi_init()
{
    // 确保处于 STA 模式
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    Set.WiFi_connect_stauts = 0;
    lv_label_set_text(ui_LabelWiFiState, "未连接");

    // 自动连接：读取上次成功保存的凭据，若有则触发连接
    // 不在这里直接 begin()（会阻塞开机自检扫描），而是置标志让 WiFi 任务去连
    Preferences prefs;
    if (prefs.begin("wificfg", true))  // 只读
    {
        String ssid = prefs.getString("ssid", "");
        String pass = prefs.getString("pass", "");
        prefs.end();
        if (ssid.length() > 0)
        {
            strncpy(Set.WiFi_name, ssid.c_str(), sizeof(Set.WiFi_name) - 1);
            Set.WiFi_name[sizeof(Set.WiFi_name) - 1] = '\0';
            strncpy(Set.WiFi_password, pass.c_str(), sizeof(Set.WiFi_password) - 1);
            Set.WiFi_password[sizeof(Set.WiFi_password) - 1] = '\0';
            Serial.printf("[WIFI] auto-connect saved ssid='%s'\r\n", Set.WiFi_name);
            Set.WiFi_connect_flag = 1;  // 交给 WiFi 任务的 WiFi_update() 执行连接
        }
    }
}
