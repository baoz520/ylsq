#include "sduser.h"
#include <SPI.h>
#include <SD.h>

// WROOM-32E 养老社区板 TF 卡：SD_CS=IO5, SCK=IO18, MISO=IO19, MOSI=IO23
#define SD_CS         5
#define SD_SCK        18
#define SD_MISO       19
#define SD_MOSI       23

SPIClass SD_SPI(HSPI);

void SD_init() 
{
    pinMode(SD_CS, OUTPUT);
    digitalWrite(SD_CS, HIGH);
    SD_SPI.begin(SD_SCK, SD_MISO, SD_MOSI);
    SD_SPI.setFrequency(4000000); // last 1000000
    if(!SD.begin(SD_CS, SD_SPI))Serial.println("Card Mount Failed");
    else Serial.println("Card Mount Success");
}