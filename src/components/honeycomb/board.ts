import { moment, sizes } from './timeline';
import * as T from 'three';

// The board uses sixteen grids of instanced hexagonal prisms. Only two grids move at a time.
export function board(
  stage: HTMLDivElement,
  pic: HTMLImageElement,
  reduced: boolean,
  output?: { width: number; height: number },
  /** The page theme. The video uses the theme of the page that exports it. */
  scheme: 'light' | 'dark' = 'dark'
) {
  const dark = scheme === 'dark';
  let time = 0,
    rx = 0.31,
    ry = -0.24,
    drag: number[] | null = null;
  let animation = 0;
  function invalidate() {
    cancelAnimationFrame(animation);
    animation = requestAnimationFrame(frame);
  }
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true }),
    scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.1, 80);
  stage.append(renderer.domElement);
  renderer.setPixelRatio(output ? 1 : Math.min(devicePixelRatio, 2));
  function resize() {
    const w = output?.width ?? stage.clientWidth,
      h = output?.height ?? stage.clientHeight;
    renderer.setSize(w, h, false);
    if (!output) invalidate();
    camera.aspect = w / h;
    camera.position.z = Math.max(7.8, (pic.width < pic.height ? 7 : 11.5) / camera.aspect);
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  if (!output) observer.observe(stage);
  resize();
  const group = new T.Group();
  scene.add(group, dark ? new T.HemisphereLight(0xffefcd, 0x542807, 1.5) : new T.HemisphereLight(0xffffff, 0x8d94a0, 1.7));
  const light = new T.DirectionalLight(dark ? 0xffe6b0 : 0xffffff, 2);
  light.position.set(-4, 5, 4);
  scene.add(light);
  stage.onpointerdown = (e) => {
    stage.setPointerCapture(e.pointerId);
    drag = [e.clientX, e.clientY, rx, ry];
  };
  stage.onpointermove = (e) => {
    if (drag) {
      rx = T.MathUtils.clamp(drag[2] + (e.clientY - drag[1]) * 0.007, -1, 1);
      invalidate();
      ry = T.MathUtils.clamp(drag[3] + (e.clientX - drag[0]) * 0.007, -1, 1);
    }
  };
  stage.onlostpointercapture = () => (drag = null);

  // Change the grid bounds, not the proportions of each cell.
  const ratio = pic.width / pic.height;
  const width = Math.min(6, 4 * ratio);
  const height = width / ratio;
  const longest = Math.max(width, height);
  const boards: { mesh: T.InstancedMesh; points: number[][] }[] = [];
  for (const n of sizes) {
    const r = longest / (n * Math.sqrt(3)),
      points: number[][] = [];
    for (let j = -n; j <= n; j++)
      for (let i = -n; i <= n; i++) {
        const x = (i + 0.5 * (Math.abs(j) % 2)) * Math.sqrt(3) * r,
          y = j * 1.5 * r;
        if (Math.abs(x) < width / 2 && Math.abs(y) < height / 2) points.push([x, y]);
      }
    const geo = new T.CylinderGeometry(r * 0.966, r * 0.91, 0.12 + r * 0.65, 6).rotateX(Math.PI / 2);
    const side = new T.MeshStandardMaterial(
      dark ? { color: 0xad702e, metalness: 0.32, roughness: 0.53 } : { color: 0xe3e7ee, metalness: 0, roughness: 0.85 }
    );
    const face = new T.MeshBasicMaterial(),
      mesh = new T.InstancedMesh(geo, [side, face, side], points.length);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((n * width) / longest));
    c.height = Math.max(1, Math.round((n * height) / longest));
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pic, 0, 0, c.width, c.height);
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    const col = new T.Color();
    points.forEach(([x, y], k) => {
      const offset =
        4 *
        (Math.min(c.width - 1, Math.floor((x / width + 0.5) * c.width)) +
          c.width * Math.min(c.height - 1, Math.floor((0.5 - y / height) * c.height)));
      const a = pixels[offset],
        b = pixels[offset + 1],
        d = pixels[offset + 2];
      mesh.setColorAt(k, col.setRGB(a / 255, b / 255, d / 255, T.SRGBColorSpace));
    });
    mesh.frustumCulled = false;
    group.add(mesh);
    boards.push({ mesh, points });
  }
  const image = document.createElement('canvas');
  const factor = Math.min(1, 2048 / Math.max(pic.width, pic.height));
  image.width = Math.max(1, Math.round(pic.width * factor));
  image.height = Math.max(1, Math.round(pic.height * factor));
  image.getContext('2d')!.drawImage(pic, 0, 0, image.width, image.height);
  const tex = new T.CanvasTexture(image);
  tex.colorSpace = T.SRGBColorSpace;
  tex.needsUpdate = true;
  const photo = new T.Mesh(
    new T.PlaneGeometry(width, height),
    new T.MeshBasicMaterial({ map: tex, transparent: true })
  );
  group.add(photo);
  const obj = new T.Object3D();

  function frame() {
    const { level, phase } = moment(time);
    const elapsed = reduced ? 2 : phase;
    const face = level === sizes.length;
    const tilt = face ? 1 - T.MathUtils.smoothstep(elapsed, 0, 0.8) : 1;
    group.rotation.set(rx * tilt, ry * tilt, 0);
    photo.visible = face;
    photo.material.opacity = T.MathUtils.smoothstep(elapsed, 0, 0.85);
    photo.position.z = 0.22;
    boards.forEach(({ mesh, points }, i) => {
      mesh.visible = i === level || (i === level - 1 && elapsed < 1.4);
      if (!mesh.visible) return;
      points.forEach(([x, y], k) => {
        const f = T.MathUtils.smoothstep(elapsed - (x + 3) * 0.11 - (y + 2) * 0.045, 0, 0.5);
        const a = i === level ? f : 1 - f;
        obj.position.set(x, y, Math.sin(a * Math.PI) * 0.49);
        obj.rotation.y = (1 - a) * 1.57 * (i === level ? 1 : -1);
        obj.scale.setScalar(Math.max(0.00001, a));
        obj.updateMatrix();
        mesh.setMatrixAt(k, obj.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
    renderer.render(scene, camera);
  }

  return {
    draw(t: number) {
      time = t;
      frame();
      return renderer.domElement;
    },
    show(t: number) {
      time = t;
      invalidate();
    },
    dispose() {
      cancelAnimationFrame(animation);
      observer.disconnect();
      stage.onpointerdown = stage.onpointermove = stage.onlostpointercapture = null;
      for (const { mesh } of boards) {
        mesh.geometry.dispose();
        mesh.dispose();
        for (const mat of new Set(Array.isArray(mesh.material) ? mesh.material : [mesh.material])) mat.dispose();
      }
      photo.geometry.dispose();
      photo.material.dispose();
      tex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
