#ifndef MEMORY_GAME_H
#define MEMORY_GAME_H

#include "config.h"

struct _lv_obj_t;
typedef struct _lv_obj_t lv_obj_t;

// 记忆训练游戏（认知症照护）：颜色-声音匹配 + 短时记忆序列
void memory_game_init();
void memory_game_update();          // 每 10ms 调用，驱动状态机与计时
void memory_game_start_match(lv_obj_t *parent);     // 模式1：听音辨色/颜色匹配
void memory_game_start_sequence(lv_obj_t *parent);  // 模式2：序列记忆(Simon)
void memory_game_stop();

// 训练统计（NVS 持久化）
void memory_stats_load();
void memory_stats_show(lv_obj_t *parent);   // 在指定容器绘制统计面板
void memory_stats_sync();                   // WiFi 上报照护端

// 对外状态（供 UI 判断是否在游戏中）
extern bool g_memory_running;

#endif
