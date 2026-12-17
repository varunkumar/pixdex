import * as T from 'three';

// The board uses six grids of instanced hexagonal prisms. Only two grids move at a time.
export function board(stage: HTMLDivElement, pic: HTMLImageElement, reduced: boolean) {
  let level = 0,
    begin = performance.now(),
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
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  function resize() {
    const w = stage.clientWidth,
      h = stage.clientHeight;
    renderer.setSize(w, h, false);
    invalidate();
    camera.aspect = w / h;
    camera.position.z = Math.max(7.8, 11.5 / camera.aspect);
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  const group = new T.Group();
  scene.add(group, new T.HemisphereLight(0xffefcd, 0x542807, 1.5));
  const light = new T.DirectionalLight(0xffe6b0, 2);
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

  const scale = Math.min(1, pic.width / pic.height / 1.5);
  group.scale.set(scale, Math.min(1, (1.5 * pic.height) / pic.width), 1);
  const sizes = [7, 11, 18, 32, 55, 90],
    boards: { mesh: T.InstancedMesh; points: number[][] }[] = [];
  for (const n of sizes) {
    const r = 6 / (n * 1.732),
      points: number[][] = [];
    for (let j = -n; j <= n; j++)
      for (let i = -n; i <= n; i++) {
        const x = (i + 0.5 * (Math.abs(j) % 2)) * 1.732 * r,
          y = j * 1.5 * r;
        if (Math.abs(x) < 3 && Math.abs(y) < 2) points.push([x, y]);
      }
    const geo = new T.CylinderGeometry(r * 0.966, r * 0.91, 0.12 + r * 0.65, 6).rotateX(Math.PI / 2);
    const side = new T.MeshStandardMaterial({ color: 0xad702e, metalness: 0.32, roughness: 0.53 });
    const face = new T.MeshBasicMaterial(),
      mesh = new T.InstancedMesh(geo, [side, face, side], points.length);
    const c = document.createElement('canvas');
    c.width = n;
    c.height = Math.round(n / 1.5);
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pic, 0, 0, n, c.height);
    const pixels = ctx.getImageData(0, 0, n, c.height).data;
    const col = new T.Color();
    points.forEach(([x, y], k) => {
      const offset = 4 * (Math.floor((x / 6 + 0.5) * n) + n * Math.floor((0.5 - y / 4) * c.height));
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
  const photo = new T.Mesh(new T.PlaneGeometry(6, 4), new T.MeshBasicMaterial({ map: tex, transparent: true }));
  group.add(photo);
  const obj = new T.Object3D();

  function frame(t: number) {
    const elapsed = reduced ? 2 : (t - begin) / 1000;
    const x = level === 6 ? 0 : rx,
      y = level === 6 ? 0 : ry;
    if (!reduced && (elapsed < 1.6 || Math.abs(group.rotation.x - x) + Math.abs(group.rotation.y - y) > 0.0002))
      invalidate();
    if (reduced) group.rotation.set(x, y, 0);
    group.rotation.x += (x - group.rotation.x) * 0.13;
    group.rotation.y += (y - group.rotation.y) * 0.13;
    photo.visible = level === 6;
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
    show(n: number) {
      level = n;
      begin = performance.now();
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
