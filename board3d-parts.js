// What the 3D boards share (web/board3d.js, web/board3d-backgammon.js): materials, painted surfaces and picking.
import * as THREE from "./vendor/three.bundle.min.js";

export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

export function solid(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...options });
}

export function glossy(color, options = {}) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.45, ...options });
}

export function mesh(geometry, material, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

// A top surface painted on a canvas. `paint(ctx, unit)` draws in board units, with the origin at the
// top-left corner of a cols x rows area.
export function paintedTexture(cols, rows, paint) {
  const kPixelsPerUnit = Math.min(128, Math.floor(1800 / Math.max(cols, rows)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cols * kPixelsPerUnit);
  canvas.height = Math.round(rows * kPixelsPerUnit);
  const ctx = canvas.getContext("2d");
  ctx.scale(kPixelsPerUnit, kPixelsPerUnit);
  paint(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// A number from 0 to 1 that looks random and is the same for the same `n`.
const scatter = (n) => { const s = Math.sin(n * 127.1) * 43758.5; return s - Math.floor(s); };

// Wood whose grain runs along the width. `uneven` (0 to 1) is how irregular its lines are.
export function paintWood(ctx, w, h, base, grain, uneven = 0) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = grain;
  const kLines = 90;
  for (let i = 0; i < kLines; i++) {
    const y = ((i + uneven * 2.5 * scatter(i)) / kLines) * h;
    const wave = 0.05 + 0.04 * Math.sin(i * 1.7);
    ctx.globalAlpha = (0.08 + 0.1 * Math.abs(Math.sin(i * 2.3))) * (1 - uneven * 0.8 * scatter(i + 0.3));
    ctx.lineWidth = (0.012 + 0.02 * Math.abs(Math.sin(i * 0.9))) * (1 + uneven * 2 * scatter(i + 0.6));
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.3, y + wave, w * 0.6, y - wave * 1.6, w, y + wave * 0.6);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function strokeLines(ctx, lines, color, lineWidth) {
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of lines) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
  ctx.stroke();
}

export function paintDot(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

// A slab with its top at y = 0 and a painted top surface.
export function paintedSlab(w, d, thickness, sideColor, paint) {
  const group = new THREE.Group();
  const body = mesh(new THREE.RoundedBoxGeometry(w, thickness, d, 4, 0.12), solid(sideColor));
  body.position.y = -thickness / 2 - 0.002;
  const top = mesh(new THREE.PlaneGeometry(w - 0.2, d - 0.2),
    new THREE.MeshStandardMaterial({ map: paintedTexture(w - 0.2, d - 0.2, paint), roughness: 0.65 }), { cast: false });
  top.rotation.x = -Math.PI / 2;
  group.add(body, top);
  return group;
}

// Intersect the ray with the plane y = 0 and turn the point into a cell.
export function pickOnPlane(cellAt) {
  return ({ ray }) => {
    if (ray.direction.y >= 0) return -1;
    const t = -ray.origin.y / ray.direction.y;
    return cellAt(ray.origin.clone().addScaledVector(ray.direction, t));
  };
}
