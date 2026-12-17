#ifndef XIAOZHI_AI_STUB_H
#define XIAOZHI_AI_STUB_H

// WROOM-32E 养老社区板适配：小智语音功能禁用桩。
// 本文件位于 src/ 下，#include "xiaozhi_ai.h" 会优先命中此文件，
// 避免链接 lib/baidu-xiaozhi 的 I2S 实现（与屏幕/SD/音乐引脚冲突）。

#include <Arduino.h>

inline void xiaozhi_init() {}
inline void xiaozhi_loop() {}
inline bool xiaozhi_listen() { return false; }
inline String xiaozhi_question() { return String(""); }
inline bool xiaozhi_speak() { return false; }
inline String xiaozhi_answer(bool mode) { (void)mode; return String(""); }

#endif
