#include <cassert>
#include <cstdio>
#include <initializer_list>
#include "../Firmwares/UGV_AMR/lidar_motor.h"

int main() {
  assert(LidarMotor::alvo_valido(0)==6);
  assert(LidarMotor::alvo_valido(1)==6);
  assert(LidarMotor::alvo_valido(2)==2);
  assert(LidarMotor::alvo_valido(8)==8);
  assert(LidarMotor::alvo_valido(9)==6);
  LidarMotor m;
  assert(m.passo(200,6,0,0)==.5f);
  assert(m.passo(400,6,1000,400)==.5f);
  for (uint32_t t=600;t<3900;t+=200) assert(m.passo(t,6,1000,t)==.5f);
  assert(m.passo(4000,6,1800,4000)>.5f);
  const float antes=m.duty;
  assert(m.passo(4200,6,2160,4200)==antes);
  assert(m.passo(4400,6,2500,4400)<antes);
  assert(m.passo(5000,6,1800,4400)==.5f); // pacote vencido não aumenta PWM
  // Planta sintética: 6 Hz precisa de 57% (não 50%). Confere convergência e alvos.
  for (int alvo: {2,6,8}) {
    LidarMotor c;
    for(uint32_t t=200;t<90000;t+=200) {
      const auto dps=(uint16_t)(c.duty/.57f*2160);
      c.passo(t,alvo,dps,t);
      assert(c.duty>=.1f && c.duty<=.9f);
    }
    assert(fabsf(c.duty/.57f*6-alvo)<.06f);
  }
  // Travamento/sensor sem resposta: limita o duty e reinicia a tentativa.
  LidarMotor travado; bool voltou=false; float maior=0;
  for(uint32_t t=200;t<30000;t+=200) {
    float d=travado.passo(t,8,360,t);
    if(d>maior) maior=d;
    if(maior>=.899f && d==.5f) voltou=true;
  }
  assert(voltou);
  LidarMotor wrap;
  wrap.passo(0xfffffff0u,6,2160,0xfffffff0u);
  assert(wrap.passo(200,6,2160,200)==.5f);
  puts("Controle LiDAR: migracao, partida, dados vencidos, convergencia, saturacao e overflow OK.");
}
