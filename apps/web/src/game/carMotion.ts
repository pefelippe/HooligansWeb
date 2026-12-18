/** Movimento só de desenho de um veículo (a simulação manda apenas posição, giro e velocidade). */
export interface CarMotion {
  yaw: number | null;
  speed: number;
  /** Aceleração para a frente e para o lado, suavizadas (m/s²; lado + = virando para o +yaw). */
  accel: number;
  lateral: number;
  /** Balanço da carroceria ou inclinação da moto (rad) e a velocidade dele (mola). */
  roll: number;
  rollV: number;
  /** + = nariz para baixo (freando); − = empinando (arrancando). */
  pitch: number;
  pitchV: number;
  /** Roda da frente virada (rad). */
  steer: number;
  /** Ângulo girado pelas rodas (rad). */
  spin: number;
  /** Ângulo da pedivela (rad): anda mais devagar que a roda. */
  pedal: number;
}

export const newCarMotion = (): CarMotion => ({ yaw: null, speed: 0, accel: 0, lateral: 0, roll: 0, rollV: 0, pitch: 0, pitchV: 0, steer: 0, spin: 0, pedal: 0 });

const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Avança um quadro. `duasRodas` deita para dentro da curva e empina; o resto balança para fora na suspensão. */
export function stepCarMotion(m: CarMotion, yaw: number, speed: number, dt: number, duasRodas: boolean, wheelRadius: number, wheelbase: number): void {
  if (dt <= 0) return;
  const h = Math.min(dt, 0.05);
  const rate = m.yaw === null ? 0 : clamp(wrap(yaw - m.yaw) / dt, 4);
  const acc = m.yaw === null ? 0 : clamp((speed - m.speed) / dt, 30);
  m.yaw = yaw;
  m.speed = speed;
  const k = 1 - Math.exp(-h * 10);
  m.accel += (acc - m.accel) * k;
  m.lateral += (speed * rate - m.lateral) * k;
  m.spin = (m.spin + (speed / wheelRadius) * dt) % (Math.PI * 2);
  m.pedal = (m.pedal + Math.max(0, speed / wheelRadius) * 0.4 * dt) % (Math.PI * 2);
  // Ângulo da roda que faria esta curva (modelo de bicicleta); parado, volta ao centro.
  const steer = Math.abs(speed) > 0.6 ? clamp(Math.atan((rate * wheelbase) / speed), duasRodas ? 0.45 : 0.6) : 0;
  m.steer += (steer - m.steer) * (1 - Math.exp(-h * 12));
  // Três coordenadas: rotação em z positiva joga o topo para −x, e +yaw vira para +x.
  const roll = duasRodas ? -clamp(Math.atan(m.lateral / 9.8), 0.62) : clamp(m.lateral * 0.0065, 0.09);
  const pitch = duasRodas ? (m.accel > 0 ? -clamp(Math.max(0, m.accel - 2) * 0.02, 0.2) : clamp(-m.accel * 0.006, 0.07)) : clamp(-m.accel * 0.006, 0.06);
  // Mola: a carroceria passa um pouco do ponto e volta (moto mais firme).
  const [stiff, damp] = duasRodas ? [120, 18] : [110, 9];
  m.rollV += ((roll - m.roll) * stiff - m.rollV * damp) * h;
  m.roll += m.rollV * h;
  m.pitchV += ((pitch - m.pitch) * stiff - m.pitchV * damp) * h;
  m.pitch += m.pitchV * h;
}
