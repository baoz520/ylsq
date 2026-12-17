#include "task.h"
#include "ui/src/ui.h"  
#include "wifiuser.h"
#include "data.h"
#include "sduser.h"
#include "music.h"
#include "xiaozhi_ai.h"
#include "xiaozhi.h"

TaskHandle_t WiFiHandle = nullptr;
TaskHandle_t serialHandle = nullptr;
TaskHandle_t xiaozhiHandle = nullptr;

void task_init()
{
    xTaskCreatePinnedToCore(lvgl_task, "lvgl_task", 1024*30, NULL, 2, NULL, 1);
    // data_task 要跑 HTTPS 天气请求（TLS 握手）+ ArduinoJson，5KB 栈会溢出崩溃
    xTaskCreatePinnedToCore(data_task, "data_task", 1024*16, NULL, 1, NULL, 0);
    xTaskCreatePinnedToCore(music_task, "music_task", 1024*10, NULL, 1, NULL, 0);
    // 让 WiFi 任务开机就运行，不依赖"进入设置页"事件，否则扫描/连接不会触发
    WiFiTask_create();
}

void WiFiTask_create()
{
    if(WiFiHandle == nullptr)
    {
        xTaskCreatePinnedToCore(WiFi_task, "WiFi_task", 1024*5, NULL, 1, &WiFiHandle, 0);
    }
}

void serialTask_create()
{
    if(serialHandle == nullptr)
    {
        xTaskCreatePinnedToCore(serial_task, "serial_task", 1024*5, NULL, 1, &serialHandle, 0);
    }
}

void xiaozhiTask_create()
{
    if(xiaozhiHandle == nullptr)
    {
        xTaskCreatePinnedToCore(xiaozhi_task, "xiaozhi_task", 1024*5, NULL, 1, &xiaozhiHandle, 0);
    }
}

void WiFiTask_delete()
{
    if(WiFiHandle != nullptr)
    {
        Set.WiFi_button_flag = true;
        
        vTaskDelete(WiFiHandle);
        WiFiHandle = nullptr;
    }
}

void serialTask_delete()
{
    if(serialHandle != nullptr)
    {
        vTaskDelete(serialHandle);
        serialHandle = nullptr;
    }
}

void xiaozhiTask_delete()
{
    if(xiaozhiHandle != nullptr)
    {
        Xiaozhi.ask_flag = false;
        Xiaozhi.answer_flag = false;
        if(lv_obj_has_state(ui_SwitchXiaoZhiSpeak, LV_STATE_CHECKED))
        {
            lv_obj_clear_state(ui_SwitchXiaoZhiSpeak, LV_STATE_CHECKED);
        } 

        vTaskDelete(xiaozhiHandle);
        xiaozhiHandle = nullptr;
    }
}

void lvgl_task(void *pt)
{
    while(1)
    {
        lv_timer_handler();  
        vTaskDelay(5);      
    }
}

void WiFi_task(void *pt)
{
    // 开机延迟 3 秒做一次纯验证扫描（只打印结果，不写全局状态，避免干扰 UI）
    vTaskDelay(3000 / portTICK_PERIOD_MS);
    WiFi.mode(WIFI_STA);
    int bootN = WiFi.scanNetworks();
    Serial.printf("[WIFI] boot verify scan = %d networks\r\n", bootN);
    WiFi.scanDelete();

    while(1)
    {
        WiFi_update();
        vTaskDelay(50);
    }
}

void data_task(void *pt)
{
    while(1)
    {
        data_update();
        vTaskDelay(1000);
    }
}

void serial_task(void *pt)
{
    while(1)
    {
        if(Serial.available()) 
        {
            String RX = Serial.readStringUntil('\n');
            Uart.rx_data = RX.c_str();
            lv_textarea_add_text(ui_TextAreaRX, Uart.rx_data);
        }
        vTaskDelay(50);
    }   
}

void music_task(void *pt)
{
    while(1)
    {
        music_update();
        vTaskDelay(5);
    }
}

void xiaozhi_task(void *pt)
{
    while(1)
    {
        xiaozhi_update();
        vTaskDelay(5);
    }
}