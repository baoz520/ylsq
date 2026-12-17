#include "memory_game.h"
#include "config.h"
#include "ui/src/ui.h"
#include <lvgl.h>
#include <Preferences.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <driver/ledc.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

// ============ 颜色定义（4 大按钮）============
// 颜色匹配训练用：红/绿/蓝/黄；对应音阶 do/mi/sol/do'
struct ColorDef {
    const char *name;
    uint32_t color;
    uint32_t freq;   // 音阶频率 Hz
};
static const ColorDef COLORS[4] = {
    {"红", 0xE74C3C, 262},   // do
    {"绿", 0x2ECC71, 330},   // mi
    {"蓝", 0x3498DB, 392},   // sol
    {"黄", 0xF1C40F, 523},   // do'
};
#define NCOLOR 4

// ============ 状态机 ============
enum GameState { ST_IDLE, ST_SHOW, ST_INPUT, ST_FEEDBACK, ST_RESULT };
static GameState st = ST_IDLE;

bool g_memory_running = false;

// 模式：0=颜色匹配(听音/看提示点同色)，1=序列记忆(Simon)
static int mode = 0;

// 序列（最多 8 步）
static uint8_t seq[8];
static int seqLen = 0;         // 当前序列长度
static int seqShowIdx = 0;     // 正在演示的下标
static int inputIdx = 0;       // 玩家已输入到第几个

static uint32_t stateMs = 0;   // 进入当前状态的毫秒时刻
static uint32_t reactStart = 0;
static uint32_t reactSum = 0;  // 本局累计反应时间
static int reactCnt = 0;

// 本局统计
static int roundCorrect = 0;
static int roundTotal = 0;

// ============ 累计统计（NVS）============
struct MemStats {
    uint32_t sessions;      // 训练局数
    uint32_t totalRounds;   // 累计题数
    uint32_t correctRounds; // 累计正确题数
    uint32_t reactSumMs;    // 累计反应时间
    uint32_t reactCount;    // 反应样本数
};
static MemStats stats = {0,0,0,0,0};

// ============ UI 对象 ============
static lv_obj_t *gameScr = nullptr;      // 游戏所在屏幕
static lv_obj_t *gameRoot = nullptr;     // 游戏内容容器（独立于返回按钮）
static lv_obj_t *pendingParent = nullptr;// 延迟到 lv_timer 里再建 UI，避免事件回调中删对象
static lv_obj_t *lblTitle = nullptr;
static lv_obj_t *lblInfo = nullptr;
static lv_obj_t *lblResult = nullptr;
static lv_obj_t *colorBtn[4] = {nullptr};
static lv_timer_t *gameTimer = nullptr;

// 照护端上报地址（可在 NVS 配置）
#define REPORT_URL_DEFAULT "http://api.seniverse.com/v3/weather/now.json"  // 占位，实际改照护端地址
static String reportUrl = REPORT_URL_DEFAULT;

// ============ 音阶：LEDC 输出到 IO26 经板载功放 ============
static bool toneOn = false;
static bool toneAttached = false;
static void tone_init()
{
    if (toneAttached) return;
    ledcSetup(0, 262, 8);
    ledcAttachPin(26, 0);
    ledcWrite(0, 0);
    toneAttached = true;
}
static void tone_play(uint32_t freq)
{
    tone_init();
    ledcSetup(0, freq, 8);
    ledcWrite(0, 128);   // 50% 占空比
    toneOn = true;
}
static void tone_stop()
{
    if (toneOn) {
        ledcWrite(0, 0);
        toneOn = false;
    }
}

// ============ NVS 读写 ============
void memory_stats_load()
{
    Preferences prefs;
    if (prefs.begin("memtrain", true)) {
        stats.sessions      = prefs.getUInt("sessions", 0);
        stats.totalRounds   = prefs.getUInt("rounds", 0);
        stats.correctRounds = prefs.getUInt("correct", 0);
        stats.reactSumMs    = prefs.getUInt("rsum", 0);
        stats.reactCount    = prefs.getUInt("rcnt", 0);
        reportUrl           = prefs.getString("url", REPORT_URL_DEFAULT);
        prefs.end();
    }
}
static void memory_stats_save()
{
    Preferences prefs;
    if (prefs.begin("memtrain", false)) {
        prefs.putUInt("sessions", stats.sessions);
        prefs.putUInt("rounds", stats.totalRounds);
        prefs.putUInt("correct", stats.correctRounds);
        prefs.putUInt("rsum", stats.reactSumMs);
        prefs.putUInt("rcnt", stats.reactCount);
        prefs.putString("url", reportUrl);
        prefs.end();
    }
}

// ============ UI 构建 ============
static void color_btn_event(lv_event_t *e)
{
    if (!g_memory_running || st != ST_INPUT) return;
    lv_obj_t *btn = lv_event_get_target(e);
    int picked = -1;
    for (int i = 0; i < NCOLOR; i++) if (btn == colorBtn[i]) picked = i;
    if (picked < 0) return;

    uint32_t now = millis();
    uint32_t react = now - reactStart;

    if (mode == 0) {
        // 颜色匹配：提示色 == 选中色
        bool ok = (picked == seq[0]);
        roundTotal++;
        stats.totalRounds++;
        if (ok) {
            roundCorrect++;
            stats.correctRounds++;
            reactSum += react; reactCnt++;
            stats.reactSumMs += react; stats.reactCount++;
            tone_play(880); delay(120); tone_stop();
            lv_label_set_text(lblResult, "正确!");
            lv_obj_set_style_text_color(lblResult, lv_color_hex(0x27AE60), 0);
        } else {
            tone_play(160); delay(200); tone_stop();
            lv_label_set_text_fmt(lblResult, "再试一次 (正确的是%s)", COLORS[seq[0]].name);
            lv_obj_set_style_text_color(lblResult, lv_color_hex(0xE74C3C), 0);
        }
        st = ST_FEEDBACK;
        stateMs = now;
    } else {
        // 序列记忆：按顺序输入
        bool ok = (picked == seq[inputIdx]);
        tone_play(COLORS[picked].freq); delay(100); tone_stop();
        if (ok) {
            inputIdx++;
            if (inputIdx >= seqLen) {
                roundTotal++; stats.totalRounds++;
                roundCorrect++; stats.correctRounds++;
                reactSum += react; reactCnt++;
                stats.reactSumMs += react; stats.reactCount++;
                lv_label_set_text(lblResult, "全对! 很好!");
                lv_obj_set_style_text_color(lblResult, lv_color_hex(0x27AE60), 0);
                st = ST_FEEDBACK; stateMs = now;
            } else {
                lv_label_set_text_fmt(lblInfo, "已输入 %d/%d", inputIdx, seqLen);
            }
        } else {
            roundTotal++; stats.totalRounds++;
            lv_label_set_text(lblResult, "顺序错了, 再来一次");
            lv_obj_set_style_text_color(lblResult, lv_color_hex(0xE74C3C), 0);
            st = ST_FEEDBACK; stateMs = now;
        }
    }
}

static void build_game_ui(lv_obj_t *parent)
{
    gameScr = parent;
    // 只删除自己上次创建的内容容器，绝不清空 parent（返回按钮是 ui.cpp 建的兄弟节点）
    if (gameRoot != nullptr) {
        lv_obj_del(gameRoot);
        gameRoot = nullptr;
    }
    colorBtn[0] = colorBtn[1] = colorBtn[2] = colorBtn[3] = nullptr;

    gameRoot = lv_obj_create(parent);
    lv_obj_set_size(gameRoot, lv_obj_get_width(parent), lv_obj_get_height(parent));
    lv_obj_align(gameRoot, LV_ALIGN_TOP_LEFT, 0, 0);
    lv_obj_set_style_pad_all(gameRoot, 0, 0);
    lv_obj_set_style_border_width(gameRoot, 0, 0);
    lv_obj_set_style_bg_color(gameRoot, lv_color_hex(0xFDF6E3), 0);
    lv_obj_clear_flag(gameRoot, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_move_background(gameRoot);   // 让返回按钮仍在最上层

    lblTitle = lv_label_create(gameRoot);
    lv_label_set_text(lblTitle, mode == 0 ? "颜色匹配训练" : "记忆序列训练");
    lv_obj_set_style_text_font(lblTitle, &ui_font_AlimamaShuHeiTiFont16Bpp4, 0);
    lv_obj_set_style_text_color(lblTitle, lv_color_hex(0x2C3E50), 0);
    lv_obj_align(lblTitle, LV_ALIGN_TOP_MID, 0, 6);

    lblInfo = lv_label_create(gameRoot);
    lv_label_set_text(lblInfo, "请听提示音");
    lv_obj_set_style_text_font(lblInfo, &ui_font_AlimamaShuHeiTiFont16Bpp4, 0);
    lv_obj_align(lblInfo, LV_ALIGN_TOP_MID, 0, 32);

    // 2x2 大色块按钮，适合老人按压
    int pos[4][2] = {{-78,-42},{78,-42},{-78,42},{78,42}};
    for (int i = 0; i < NCOLOR; i++) {
        lv_obj_t *b = lv_btn_create(gameRoot);
        lv_obj_set_size(b, 140, 70);
        lv_obj_set_pos(b, pos[i][0], pos[i][1]);  // 相对 CENTER
        lv_obj_set_align(b, LV_ALIGN_CENTER);
        lv_obj_set_style_bg_color(b, lv_color_hex(COLORS[i].color), 0);
        lv_obj_set_style_radius(b, 12, 0);
        lv_obj_set_style_bg_opa(b, LV_OPA_50, 0);   // 默认半亮
        lv_obj_t *lb = lv_label_create(b);
        lv_label_set_text(lb, COLORS[i].name);
        lv_obj_set_style_text_font(lb, &ui_font_AlimamaShuHeiTiFont16Bpp4, 0);
        lv_obj_set_style_text_color(lb, lv_color_white(), 0);
        lv_obj_center(lb);
        lv_obj_add_event_cb(b, color_btn_event, LV_EVENT_CLICKED, NULL);
        colorBtn[i] = b;
    }

    lblResult = lv_label_create(gameRoot);
    lv_label_set_text(lblResult, "");
    lv_obj_set_style_text_font(lblResult, &ui_font_AlimamaShuHeiTiFont16Bpp4, 0);
    lv_obj_align(lblResult, LV_ALIGN_BOTTOM_MID, 0, -6);
}

// 高亮某个色块
static void highlight(int idx, bool on)
{
    if (idx < 0 || idx >= NCOLOR || colorBtn[idx] == nullptr) return;
    lv_obj_set_style_bg_opa(colorBtn[idx], on ? LV_OPA_COVER : LV_OPA_50, 0);
    if (on) tone_play(COLORS[idx].freq); else tone_stop();
}

// ============ 状态机 ============
static void to_show()
{
    st = ST_SHOW;
    stateMs = millis();
    seqShowIdx = 0;
    inputIdx = 0;
    lv_label_set_text(lblInfo, "注意看和听...");
    lv_label_set_text(lblResult, "");
}

void memory_game_update()
{
    // 事件回调里只置标记，真正建/删 UI 放到 lv_timer 中执行，避免事件派发时对象被释放
    if (pendingParent != nullptr) {
        lv_obj_t *p = pendingParent;
        pendingParent = nullptr;
        build_game_ui(p);
        to_show();
        Serial.println("[MEM] game UI built");
    }
    if (!g_memory_running || gameScr == nullptr) return;
    uint32_t now = millis();

    switch (st) {
    case ST_SHOW:
        // 每 600ms 演示一个：亮 350ms + 灭 250ms
        {
            uint32_t ph = (now - stateMs) / 600;
            uint32_t inPh = (now - stateMs) % 600;
            if (ph < (uint32_t)(mode == 0 ? 1 : seqLen)) {
                int idx = (mode == 0) ? 0 : seq[ph];
                if (inPh < 350) highlight(idx, true);
                else {
                    for (int i = 0; i < NCOLOR; i++) highlight(i, false);
                }
            } else {
                for (int i = 0; i < NCOLOR; i++) highlight(i, false);
                // 进入输入
                st = ST_INPUT;
                stateMs = now;
                reactStart = now;
                lv_label_set_text(lblInfo, "请按对应的颜色");
            }
        }
        break;

    case ST_FEEDBACK:
        if (now - stateMs > 1000) {
            if (mode == 0) {
                // 颜色匹配：连对 3 题过关
                if (roundCorrect >= 3 && roundCorrect % 3 == 0) {
                    st = ST_RESULT; stateMs = now;
                } else {
                    seq[0] = random(0, NCOLOR);
                    to_show();
                }
            } else {
                // 序列记忆：答对进入下一长度，答错重来本长度
                seqLen = (inputIdx >= seqLen) ? (seqLen < 8 ? seqLen + 1 : 8) : seqLen;
                for (int i = 0; i < seqLen; i++) seq[i] = random(0, NCOLOR);
                if (inputIdx >= 4 || roundCorrect >= 4) {
                    st = ST_RESULT; stateMs = now;
                } else {
                    to_show();
                }
            }
        }
        break;

    case ST_RESULT:
        // 停留 3 秒后自动开始下一局
        if (now - stateMs > 3000) {
            stats.sessions++;
            memory_stats_save();
            st = ST_IDLE;
            g_memory_running = false;
            tone_stop();
            lv_label_set_text_fmt(lblInfo, "本局正确率 %d%%  平均反应 %dms",
                                  roundTotal ? roundCorrect*100/roundTotal : 0,
                                  reactCnt ? reactSum/reactCnt : 0);
            lv_label_set_text(lblResult, "训练完成");
        }
        break;

    default:
        break;
    }
}

static void start_common(int m)
{
    mode = m;
    roundCorrect = 0; roundTotal = 0; reactSum = 0; reactCnt = 0;
    g_memory_running = true;
    seqLen = (m == 0) ? 1 : 3;
    for (int i = 0; i < seqLen; i++) seq[i] = random(0, NCOLOR);
    memory_stats_load();
}

void memory_game_start_match(lv_obj_t *parent)
{
    start_common(0);
    pendingParent = parent;   // 延迟到 lv_timer 里建 UI
    Serial.printf("[MEM] start match, parent=%p\r\n", (void*)parent);
}

void memory_game_start_sequence(lv_obj_t *parent)
{
    start_common(1);
    pendingParent = parent;
    Serial.printf("[MEM] start sequence, parent=%p\r\n", (void*)parent);
}

void memory_game_stop()
{
    g_memory_running = false;
    st = ST_IDLE;
    pendingParent = nullptr;
    tone_stop();
    // 关键：本函数在返回按钮的 LVGL 事件回调里执行，绝不能 lv_obj_del 任何对象。
    // ui.cpp 紧接着会 _ui_screen_delete(&ui_GameSon)，整个屏幕连同 gameRoot 一起释放。
    // 这里只清指针，避免野指针，也避免事件派发期间删对象触发 LoadProhibited 崩溃。
    gameRoot = nullptr;
    gameScr = nullptr;
    colorBtn[0] = colorBtn[1] = colorBtn[2] = colorBtn[3] = nullptr;
    lblTitle = lblInfo = lblResult = nullptr;
}

void memory_game_init()
{
    memory_stats_load();
    tone_init();
    Serial.printf("[MEM] stats load sessions=%d rounds=%d correct=%d\r\n",
                  stats.sessions, stats.totalRounds, stats.correctRounds);
    // 用 LVGL timer 每 20ms 驱动状态机（无需额外 FreeRTOS 任务）
    if (gameTimer == nullptr)
        gameTimer = lv_timer_create([](lv_timer_t *){ memory_game_update(); }, 20, NULL);
}

// ============ 统计面板 ============
void memory_stats_show(lv_obj_t *parent)
{
    // 不清空 parent（返回按钮由 ui.cpp 创建），用自己的内容容器
    // 本函数也在 LVGL 事件回调里调用，用异步删避免事件派发期间释放对象
    if (gameRoot != nullptr) { lv_obj_del_async(gameRoot); gameRoot = nullptr; }
    gameRoot = lv_obj_create(parent);
    lv_obj_set_size(gameRoot, lv_obj_get_width(parent), lv_obj_get_height(parent));
    lv_obj_align(gameRoot, LV_ALIGN_TOP_LEFT, 0, 0);
    lv_obj_set_style_pad_all(gameRoot, 0, 0);
    lv_obj_set_style_border_width(gameRoot, 0, 0);
    lv_obj_set_style_bg_color(gameRoot, lv_color_hex(0xFDF6E3), 0);
    lv_obj_clear_flag(gameRoot, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_move_background(gameRoot);
    memory_stats_load();

    lv_obj_t *t = lv_label_create(gameRoot);
    lv_label_set_text(t, "认知训练记录");
    lv_obj_set_style_text_font(t, &ui_font_AlimamaShuHeiTiFont16Bpp4, 0);
    lv_obj_align(t, LV_ALIGN_TOP_MID, 0, 10);

    lv_obj_t *acc = lv_label_create(gameRoot);
    // LVGL 配了 LV_SPRINTF_USE_FLOAT=0，lv_snprintf 不支持 %f，
    // 混用 %f 会让后面的变参错位导致 LoadProhibited 崩溃 → 拆成整数输出
    int rateInt = stats.totalRounds ? (int)(100*stats.correctRounds/stats.totalRounds) : 0;
    int rateDec = stats.totalRounds ? (int)((1000*stats.correctRounds/stats.totalRounds) - rateInt*10) : 0;
    uint32_t avg = stats.reactCount ? stats.reactSumMs/stats.reactCount : 0;
    lv_label_set_text_fmt(acc,
        "累计训练: %d 局\n"
        "累计答题: %d 题\n"
        "正确率: %d.%d%%\n"
        "平均反应: %d ms\n"
        "WiFi: %s",
        (int)stats.sessions, (int)stats.totalRounds, rateInt, rateDec, (int)avg,
        WiFi.status() == WL_CONNECTED ? "已连接" : "未连接");
    lv_obj_set_style_text_font(acc, &ui_font_AlimamaShuHeiTiFont16Bpp4, 0);
    lv_obj_set_style_text_color(acc, lv_color_hex(0x2C3E50), 0);
    lv_obj_align(acc, LV_ALIGN_CENTER, 0, 0);
}

// ============ WiFi 上报照护端 ============
static void sync_task(void *arg)
{
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[MEM] sync skip: wifi not connected");
        vTaskDelete(NULL);
        return;
    }
    memory_stats_load();
    HTTPClient http;
    http.setTimeout(5000);
    if (!http.begin(reportUrl)) {
        Serial.println("[MEM] sync begin failed");
        vTaskDelete(NULL);
        return;
    }
    http.addHeader("Content-Type", "application/json");
    float rate = stats.totalRounds ? (100.0f*stats.correctRounds/stats.totalRounds) : 0;
    uint32_t avg = stats.reactCount ? stats.reactSumMs/stats.reactCount : 0;
    String payload;
    payload.reserve(256);
    payload  = "{\"device\":\"elder-terminal\",\"sessions\":" + String(stats.sessions);
    payload += ",\"rounds\":" + String(stats.totalRounds);
    payload += ",\"correct\":" + String(stats.correctRounds);
    payload += ",\"accuracy\":" + String(rate, 1);
    payload += ",\"avg_reaction_ms\":" + String(avg);
    payload += "}";
    int code = http.POST(payload);
    Serial.printf("[MEM] sync httpCode=%d payload=%s\r\n", code, payload.c_str());
    http.end();
    vTaskDelete(NULL);
}

void memory_stats_sync()
{
    // 放到独立任务，避免 HTTP 阻塞 LVGL 任务导致界面卡死/看门狗复位
    xTaskCreate(sync_task, "mem_sync", 1024*8, NULL, 1, NULL);
}
