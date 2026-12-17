#include <lvgl.h>
#include <TFT_eSPI.h>
#include <XPT2046_Bitbang.h>
#include "config.h"
#include "ui/src/ui.h"  
#include "wifiuser.h"
#include "data.h"
#include "sduser.h"
#include "music.h"
#include "memory_game.h"
#include "xiaozhi_ai.h"
#include "xiaozhi.h"
#include "task.h"

static const uint16_t screenWidth  = 320;
static const uint16_t screenHeight = 240;

static lv_disp_draw_buf_t draw_buf;
static lv_color_t buf[ screenWidth * screenHeight / 10 ];
static lv_obj_t * dbg_label = nullptr;

// WROOM-32E 养老社区板：RTP_DIN=IO32, RTP_DOUT=IO39, RTP_SCK=IO25, RTP_CS=IO33
XPT2046_Bitbang touchscreen(32, 39, 25, 33);
TFT_eSPI tft = TFT_eSPI(screenWidth, screenHeight); /* TFT instance */

/* Display flushing */
void my_disp_flush( lv_disp_drv_t *disp_drv, const lv_area_t *area, lv_color_t *color_p )
{
    uint32_t w = ( area->x2 - area->x1 + 1 );
    uint32_t h = ( area->y2 - area->y1 + 1 );

    tft.startWrite();
    tft.setAddrWindow( area->x1, area->y1, w, h );
    tft.pushColors( ( uint16_t * )&color_p->full, w * h, true );
    tft.endWrite();

    lv_disp_flush_ready( disp_drv );
}

/*Read the touchpad*/
void my_touchpad_read( lv_indev_drv_t * indev_driver, lv_indev_data_t * data )
{
    TouchPoint touch = touchscreen.getTouch();

    if (touch.zRaw != 0)
    {
        data->state = LV_INDEV_STATE_PR;

        // 库按默认校准输出 0..320/0..240，但本板方向相反：
        // 实测点左上=(302,222)，点右下=(30,22)。做二次线性映射回正确方向。
        int tx = map((int)touch.x, 302, 30, 0, screenWidth);
        int ty = map((int)touch.y, 222, 22, 0, screenHeight);
        tx = constrain(tx, 0, screenWidth);
        ty = constrain(ty, 0, screenHeight);
        data->point.x = tx;
        data->point.y = ty;

        if (dbg_label != nullptr)
            lv_label_set_text_fmt(dbg_label, "T %d,%d  raw %d,%d", tx, ty, touch.xRaw, touch.yRaw);
    }
    else
    {
        data->state = LV_INDEV_STATE_REL;
    }
}

void lvgl_setup()
{
    Serial.begin( 115200 ); /* prepare for possible serial debug */

    lv_init();
    tft.begin();          /* TFT init */
    tft.setRotation( 3 ); /* Landscape orientation, flipped */

    /*Set the touchscreen calibration data,
     the actual data for your display can be acquired using
     the Generic -> Touch_calibrate example from the TFT_eSPI library*/
    touchscreen.begin();
    // 不使用库校准：setCalibration 期望 ADC 原始值(0..4095)，
    // 之前误传屏幕坐标(302/30/222/22)导致所有点击被钳到屏幕外。
    // 方向修正在 my_touchpad_read 中按库输出的 0..320 坐标做二次映射。

    lv_disp_draw_buf_init( &draw_buf, buf, NULL, screenWidth * screenHeight / 10 );

    /*Initialize the display*/
    static lv_disp_drv_t disp_drv;
    lv_disp_drv_init( &disp_drv );
    /*Change the following line to your display resolution*/
    disp_drv.hor_res = screenWidth;
    disp_drv.ver_res = screenHeight;
    disp_drv.flush_cb = my_disp_flush;
    disp_drv.draw_buf = &draw_buf;
    lv_disp_drv_register( &disp_drv );

    /*Initialize the (dummy) input device driver*/
    static lv_indev_drv_t indev_drv;
    lv_indev_drv_init( &indev_drv );
    indev_drv.type = LV_INDEV_TYPE_POINTER;
    indev_drv.read_cb = my_touchpad_read;
    lv_indev_drv_register( &indev_drv );
}

void setup()
{
    // WROOM-32E 板无板载 RGB（GPIO47/48 不存在），且 IO21 已作 LCD_BL，故禁用 RGB 初始化。
    lvgl_setup();
    SD_init();
    music_init();
    xiaozhi_init();

    ui_init();
    memory_game_init();   // 认知训练：加载统计 + 启动游戏状态机

    // 临时可见调试条：点屏幕会显示坐标，用于确认触摸是否响应
    dbg_label = lv_label_create(lv_scr_act());
    lv_label_set_text(dbg_label, "TOUCH TEST: press screen");
    lv_obj_set_style_bg_color(dbg_label, lv_color_hex(0xFF0000), 0);
    lv_obj_set_style_bg_opa(dbg_label, LV_OPA_COVER, 0);
    lv_obj_set_style_text_color(dbg_label, lv_color_white(), 0);
    lv_obj_align(dbg_label, LV_ALIGN_TOP_MID, 0, 4);

    task_init();
    WiFi_init();
}

void loop()
{

}

