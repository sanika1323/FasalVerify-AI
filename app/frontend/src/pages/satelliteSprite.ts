/* Earth-observation satellite for the sign-in page: slim body, long solar wings and a flat radar panel underneath.
   The 3D Earth page keeps its own drawing (renderSatellite in CinematicScene.tsx). */

export type Sprite = { image: HTMLCanvasElement; width: number; height: number; lens: number };

const WIDTH = 720, HEIGHT = 170, MID_X = WIDTH / 2, MID_Y = 76;
const PANELS = 4, PANEL_W = 66, PANEL_H = 50, GAP = 3, WING_START = 46;

function shade(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
  const fill = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([at, colour]) => fill.addColorStop(at, colour));
  return fill;
}

function drawPanel(g: CanvasRenderingContext2D, x: number, light: number) {
  const y = MID_Y - PANEL_H / 2;
  g.fillStyle = shade(g, x, y, x + PANEL_W, y + PANEL_H, [[0, '#4A80B5'], [0.45, '#2C5C8F'], [1, '#1D426B']]);
  g.fillRect(x, y, PANEL_W, PANEL_H);
  g.strokeStyle = 'rgba(200,222,240,.35)'; g.lineWidth = 0.6;
  g.beginPath();
  for (let i = 1; i < 6; i++) { g.moveTo(x + (PANEL_W * i) / 6, y); g.lineTo(x + (PANEL_W * i) / 6, y + PANEL_H); }
  for (let i = 1; i < 4; i++) { g.moveTo(x, y + (PANEL_H * i) / 4); g.lineTo(x + PANEL_W, y + (PANEL_H * i) / 4); }
  g.stroke();
  g.fillStyle = shade(g, x, y, x + PANEL_W, y + PANEL_H, [[0, `rgba(214,230,240,${light})`], [0.6, 'rgba(214,230,240,0)']]);
  g.fillRect(x, y, PANEL_W, PANEL_H);
  g.strokeStyle = '#DCE5EC'; g.lineWidth = 1.4; g.strokeRect(x, y, PANEL_W, PANEL_H);
}

export function satelliteSprite(scale: number): Sprite {
  const image = document.createElement('canvas');
  image.width = Math.round(WIDTH * scale); image.height = Math.round(HEIGHT * scale);
  const g = image.getContext('2d')!;
  g.scale(scale, scale); g.lineJoin = 'round'; g.lineCap = 'round';

  // booms, then solar wings
  g.strokeStyle = '#8F9BA8'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(MID_X - WING_START, MID_Y); g.lineTo(MID_X + WING_START, MID_Y); g.stroke();
  for (let i = 0; i < PANELS; i++) {
    const out = WING_START + i * (PANEL_W + GAP);
    drawPanel(g, MID_X - out - PANEL_W, 0.3 - i * 0.05);
    drawPanel(g, MID_X + out, 0.16 - i * 0.03);
  }

  // body: brushed metal with a darker side and a narrow band of muted insulation
  const left = MID_X - 25, top = MID_Y - 33;
  g.fillStyle = shade(g, left, 0, left + 50, 0, [[0, '#D3D9DE'], [0.55, '#98A3AD'], [0.62, '#5C6873'], [1, '#3C4650']]);
  g.fillRect(left, top, 50, 66);
  g.fillStyle = shade(g, left, 0, left + 50, 0, [[0, '#A8987A'], [0.6, '#7F7159'], [0.62, '#54493A'], [1, '#3A3329']]);
  g.fillRect(left, top + 40, 50, 15);
  g.strokeStyle = 'rgba(20,29,38,.45)'; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(left, top + 17); g.lineTo(left + 50, top + 17); g.moveTo(left + 31, top); g.lineTo(left + 31, top + 66); g.stroke();
  g.fillStyle = 'rgba(28,38,48,.6)'; g.fillRect(left + 7, top + 23, 15, 10);

  // star tracker and a short antenna on top
  g.fillStyle = '#6D7984'; g.fillRect(left + 7, top - 6, 11, 6);
  g.strokeStyle = '#A9B4BE'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(left + 38, top); g.lineTo(left + 38, top - 17); g.stroke();
  g.fillStyle = '#C6CED5'; g.beginPath(); g.arc(left + 38, top - 18, 2, 0, Math.PI * 2); g.fill();

  // radar panel facing the ground, with the optical sensor at its centre
  const panelY = MID_Y + 42;
  g.strokeStyle = '#7C8894'; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(MID_X - 16, MID_Y + 33); g.lineTo(MID_X - 40, panelY); g.moveTo(MID_X + 16, MID_Y + 33); g.lineTo(MID_X + 40, panelY); g.stroke();
  g.fillStyle = shade(g, 0, panelY, 0, panelY + 9, [[0, '#C9D0D6'], [0.4, '#8D98A3'], [1, '#4A555F']]);
  g.fillRect(MID_X - 82, panelY, 164, 9);
  g.strokeStyle = 'rgba(24,34,44,.45)'; g.lineWidth = 0.8; g.beginPath();
  for (let i = 1; i < 6; i++) { const x = MID_X - 82 + (164 * i) / 6; g.moveTo(x, panelY); g.lineTo(x, panelY + 9); }
  g.stroke();
  g.fillStyle = '#26313C'; g.fillRect(MID_X - 9, panelY + 9, 18, 8);
  return { image, width: WIDTH, height: HEIGHT, lens: panelY + 17 };
}
