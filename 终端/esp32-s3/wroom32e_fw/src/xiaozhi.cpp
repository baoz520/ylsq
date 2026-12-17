#include "xiaozhi.h"

// WROOM-32E 养老社区板无麦克风接口，且未配置百度/MiniMax API 密钥，
// 小智语音功能在此板上禁用（见 src/xiaozhi_ai.h 的 stub 实现）。
// 保留函数骨架保证编译与 UI 兼容。

void xiaozhi_update()
{
    // 禁用：原实现会触发 I2S 采集，与屏幕/SD/音乐共用引脚，
    // 且板上无麦克风与密钥，故留空。
}
