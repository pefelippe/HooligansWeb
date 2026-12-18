// Pintura da sede da Cearalove (arte própria, no espírito das fotos da sede real): parede preta, cobogó no alto,
// urubu bravo em tons de cinza de um lado e "SEDE SOCIAL" do outro.

export const telaMural: [number, number] = [1024, 850];
const PRETO = '#0e0f12';
const FONTE = (px: number) => `400 ${px}px Anton, "Arial Narrow", sans-serif`;

function cobogo(c: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h - 14; y += 26)
    for (let x = x0 + ((y / 26) % 2 < 1 ? 0 : 22); x < x0 + w - 34; x += 44) {
      c.fillStyle = '#000000';
      c.fillRect(x, y, 34, 16);
      c.fillStyle = 'rgba(255,255,255,0.28)';
      c.fillRect(x, y + 16, 34, 3);
    }
}

export function muralSede(c: CanvasRenderingContext2D, W: number, H: number, arte: 'mascote' | 'texto'): void {
  c.fillStyle = PRETO;
  c.fillRect(0, 0, W, H);
  if (arte === 'texto') {
    cobogo(c, 40, 24, W - 80, 170);
    c.fillStyle = '#f4f4f0';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = FONTE(150);
    c.fillText('SEDE', 440, 290);
    c.fillText('SOCIAL', 440, 450);
    c.font = FONTE(190);
    c.fillText('CEARALOVE', 440, 640, 760);
    c.fillRect(70, 745, 740, 10);
    // O ano de cima a baixo na quina, como o número pintado no pilar.
    c.fillStyle = '#f4f4f0';
    c.fillRect(884, 0, 8, H);
    c.font = FONTE(170);
    [...'1914'].forEach((n, i) => c.fillText(n, 958, 130 + i * 195, 110));
    return;
  }
  const forma = (cor: string | CanvasGradient, pts: () => void, traco = 12) => {
    c.beginPath();
    pts();
    c.closePath();
    c.fillStyle = cor;
    c.fill();
    if (traco) {
      c.lineWidth = traco;
      c.strokeStyle = '#08090b';
      c.stroke();
    }
  };
  // Asa aberta atrás: penas em leque.
  for (let i = 0; i < 7; i++)
    forma(i % 2 ? '#3a3d44' : '#565a63', () => {
      const y = 330 + i * 70;
      c.moveTo(1024, y - 120);
      c.quadraticCurveTo(820, y - 40, 690 + i * 14, y + 70);
      c.quadraticCurveTo(880, y + 60, 1024, y + 10);
    });
  // Gola de penas.
  for (let i = 0; i < 9; i++)
    forma(i % 2 ? '#f1f1ec' : '#c3c6cb', () => {
      const x = 330 + i * 62;
      c.moveTo(x - 50, 560);
      c.lineTo(x - 14, 760 + (i % 3) * 26);
      c.lineTo(x + 50, 560);
    });
  // Cabeça.
  const pele = c.createLinearGradient(300, 100, 800, 620);
  pele.addColorStop(0, '#d9dbdf');
  pele.addColorStop(0.55, '#9a9ea6');
  pele.addColorStop(1, '#4b4f57');
  forma(pele, () => {
    c.moveTo(330, 250);
    c.bezierCurveTo(400, 70, 720, 50, 830, 230);
    c.bezierCurveTo(910, 380, 880, 560, 780, 620);
    c.bezierCurveTo(640, 680, 470, 650, 400, 590);
    c.bezierCurveTo(330, 500, 300, 360, 330, 250);
  }, 16);
  // Rugas da nuca.
  c.lineWidth = 9;
  c.strokeStyle = 'rgba(20,22,27,0.6)';
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.moveTo(690 + i * 36, 190 + i * 34);
    c.quadraticCurveTo(780 + i * 22, 330 + i * 22, 730 + i * 18, 500 + i * 14);
    c.stroke();
  }
  // Bico: parte de baixo, boca com dentes e o gancho de cima.
  forma('#b9bcc2', () => {
    c.moveTo(500, 500);
    c.quadraticCurveTo(360, 600, 210, 590);
    c.quadraticCurveTo(330, 680, 540, 610);
  });
  forma('#15161a', () => {
    c.moveTo(560, 440);
    c.quadraticCurveTo(400, 520, 190, 530);
    c.quadraticCurveTo(350, 600, 560, 540);
  }, 8);
  for (let i = 0; i < 6; i++)
    forma('#f8f8f4', () => {
      const x = 285 + i * 44;
      c.moveTo(x, 520 - i * 8);
      c.lineTo(x + 20, 566 - i * 6);
      c.lineTo(x + 42, 512 - i * 8);
    }, 5);
  const bico = c.createLinearGradient(100, 250, 480, 560);
  bico.addColorStop(0, '#ffffff');
  bico.addColorStop(1, '#a6aab1');
  forma(bico, () => {
    c.moveTo(580, 300);
    c.bezierCurveTo(430, 210, 190, 250, 110, 430);
    c.bezierCurveTo(80, 530, 90, 620, 130, 690);
    c.bezierCurveTo(170, 590, 240, 530, 330, 510);
    c.bezierCurveTo(440, 490, 540, 470, 600, 420);
  }, 16);
  forma('#15161a', () => c.ellipse(330, 350, 34, 15, -0.35, 0, Math.PI * 2), 0);
  // Olho e sobrancelha bravos.
  forma('#f8f8f4', () => {
    c.moveTo(500, 280);
    c.quadraticCurveTo(600, 230, 700, 250);
    c.quadraticCurveTo(680, 350, 580, 350);
    c.quadraticCurveTo(520, 340, 500, 280);
  }, 10);
  forma('#15161a', () => c.arc(596, 296, 30, 0, Math.PI * 2), 0);
  forma('#ffffff', () => c.arc(586, 286, 9, 0, Math.PI * 2), 0);
  forma('#0b0c0f', () => {
    c.moveTo(450, 290);
    c.quadraticCurveTo(590, 250, 760, 130);
    c.quadraticCurveTo(770, 210, 700, 250);
    c.quadraticCurveTo(590, 280, 450, 290);
  }, 6);
  // Crista arrepiada.
  for (let i = 0; i < 5; i++)
    forma('#1c1e23', () => {
      const x = 520 + i * 60;
      c.moveTo(x - 34, 118 - i * 4 + i * i * 7);
      c.lineTo(x + 34, 30 + i * 14);
      c.lineTo(x + 34, 124 + i * i * 7);
    }, 6);
  cobogo(c, 20, 24, 300, 170);
  cobogo(c, 850, 24, 160, 170);
}

/** Muro ao lado do portão: a placa pintada. */
export function muroSede(c: CanvasRenderingContext2D, W: number, H: number): void {
  c.fillStyle = PRETO;
  c.fillRect(0, 0, W, H);
  c.fillStyle = '#efeadb';
  c.fillRect(20, 16, W - 40, H - 60);
  c.fillStyle = PRETO;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = FONTE(34);
  c.fillText('SEDE SOCIAL', W / 2, 42);
  c.font = FONTE(88);
  c.fillText('CEARALOVE', W / 2, 100);
  c.font = FONTE(26);
  c.fillText('LOJA · LAN HOUSE · ACADEMIA · LANCHONETE', W / 2, 158, W - 80);
}
