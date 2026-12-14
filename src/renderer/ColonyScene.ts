import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPixelAtlas, type PixelAtlas } from '../graphics/pixelAtlas';
import { STRUCTURE_DEFS, WEAPONS } from '../sim/catalog';
import { inBounds, tileIndex } from '../sim/pathfinding';
import type {
  GameScreen,
  Season,
  Structure,
  ToolMode,
  WorldState,
} from '../types/game';

export interface SceneCallbacks {
  getWorld: () => WorldState;
  getScreen: () => GameScreen;
  getTool: () => ToolMode;
  getSelectedColonistIds: () => string[];
  getEdgePan: () => boolean;
  onTileClick: (x: number, y: number, button: number, shiftKey: boolean) => void;
  onTileDrag: (x0: number, y0: number, x1: number, y1: number) => void;
  onHoverTile: (x: number, y: number) => void;
  onTickFrame: (dt: number) => void;
}

const TILE_PX = 16;
const PARTICLE_COUNT = 260;

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  r: number;
  g: number;
  b: number;
}

export class ColonyScene {
  private container: HTMLElement;
  private cb: SceneCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private atlas: PixelAtlas;

  // Terrain canvas & mesh
  private terrainCanvas: HTMLCanvasElement;
  private terrainCtx: CanvasRenderingContext2D;
  private terrainTexture: THREE.CanvasTexture;
  private terrainMesh: THREE.Mesh;
  private lastTerrainSeason: Season = 'Spring';
  private lastTerrainHash = -1;

  // Lighting
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private pointLights: THREE.PointLight[] = [];

  // Scene groups
  private propsGroup = new THREE.Group();
  private structuresGroup = new THREE.Group();
  private actorsGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();

  // Cached object maps
  private propMeshes = new Map<string, THREE.Object3D>();
  private structMeshes = new Map<string, THREE.Object3D>();
  private actorMeshes = new Map<string, { group: THREE.Group; spriteMat: THREE.MeshBasicMaterial; hpBar: THREE.Mesh; ring: THREE.Mesh; rangeRing?: THREE.Mesh }>();
  private projMeshes = new Map<string, THREE.Mesh>();
  private airshipGroup: THREE.Group;

  // Hover & drag indicators
  private hoverCursor: THREE.Mesh;
  private dragBoxMesh: THREE.Mesh;
  private isDragging = false;
  private dragStart: { x: number; y: number } | null = null;
  private dragEnd: { x: number; y: number } | null = null;
  private isPanningDrag = false;
  private panLastClient = { x: 0, y: 0 };

  // Camera rig state (RimWorld readable 2.5D ~69 deg pitch)
  private camTarget = new THREE.Vector3(26, 0, 26);
  private camDesiredTarget = new THREE.Vector3(26, 0, 26);
  private camZoom = 21;
  private camDesiredZoom = 21;
  private camYaw = 0;
  private camDesiredYaw = 0;
  private titleOrbitAngle = 0;
  private keysHeld = new Set<string>();
  private pointerNdc = new THREE.Vector2();
  private mouseClient = { x: -1, y: -1 };
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  // Reusable scratch objects (zero GC in loop)
  private _hitVec = new THREE.Vector3();
  private _camPos = new THREE.Vector3();
  private _skyColor = new THREE.Color();
  private _sunColor = new THREE.Color();

  // Pooled GPU Particles
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private particleGeo: THREE.BufferGeometry;
  private particlePosArr: Float32Array;
  private particleColArr: Float32Array;
  private particlePoints: THREE.Points;

  // Shared geometries
  private wallGeo = new THREE.BoxGeometry(1, 0.92, 1);
  private wallCapGeo = new THREE.BoxGeometry(1.04, 0.12, 1.04);
  private pipeCoreGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8);
  private pipeArmGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.55, 8);
  private shadowGeo = new THREE.CircleGeometry(0.42, 14);
  private ringGeo = new THREE.RingGeometry(0.42, 0.54, 24);
  private spritePlaneGeo = new THREE.PlaneGeometry(1.36, 1.36);
  private tallSpriteGeo = new THREE.PlaneGeometry(1.88, 1.88);

  private frameId = 0;
  private lastTimestamp = performance.now();
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.cb = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'colony-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#18242e');
    this.scene.fog = new THREE.FogExp2('#18242e', 0.011);

    // Studio RoomEnvironment reflection map on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.5, 160);
    this.renderer.setSize(w, h, false);

    // Procedural Hi-Bit Pixel Atlas
    this.atlas = createPixelAtlas();

    // Lighting rig: warm key sun + cool hemisphere fill + 6 dynamic point lights
    this.hemiLight = new THREE.HemisphereLight('#a7d0f0', '#3d362d', 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff0d2', 1.45);
    this.sunLight.position.set(36, 38, 22);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.left = -22;
    this.sunLight.shadow.camera.right = 22;
    this.sunLight.shadow.camera.top = 22;
    this.sunLight.shadow.camera.bottom = -22;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    for (let i = 0; i < 6; i++) {
      const pl = new THREE.PointLight('#ffaa44', 0, 10, 1.8);
      pl.position.set(26, 2.0, 26);
      this.scene.add(pl);
      this.pointLights.push(pl);
    }

    // Build Terrain Canvas & Extended Natural Frontier Skirt
    const world = this.cb.getWorld();
    this.terrainCanvas = document.createElement('canvas');
    this.terrainCanvas.width = world.width * TILE_PX;
    this.terrainCanvas.height = world.height * TILE_PX;
    this.terrainCtx = this.terrainCanvas.getContext('2d')!;
    this.terrainCtx.imageSmoothingEnabled = false;

    this.terrainTexture = new THREE.CanvasTexture(this.terrainCanvas);
    this.terrainTexture.magFilter = THREE.NearestFilter;
    this.terrainTexture.minFilter = THREE.NearestFilter;
    this.terrainTexture.generateMipmaps = false;
    this.terrainTexture.colorSpace = THREE.SRGBColorSpace;

    // Extended outer frontier border terrain (no floating box in void)
    const outerSkirtGeo = new THREE.PlaneGeometry(170, 170);
    outerSkirtGeo.rotateX(-Math.PI / 2);
    const outerSkirtMat = new THREE.MeshStandardMaterial({
      color: '#2d452c',
      roughness: 0.95,
      metalness: 0.02,
    });
    const outerSkirt = new THREE.Mesh(outerSkirtGeo, outerSkirtMat);
    outerSkirt.position.set(world.width / 2, -0.05, world.height / 2);
    outerSkirt.receiveShadow = true;
    this.scene.add(outerSkirt);

    // Playable terrain plane
    const terrainGeo = new THREE.PlaneGeometry(world.width, world.height);
    terrainGeo.rotateX(-Math.PI / 2);
    const terrainMat = new THREE.MeshStandardMaterial({
      map: this.terrainTexture,
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.04,
    });
    this.terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    this.terrainMesh.position.set(world.width / 2 - 0.5, 0, world.height / 2 - 0.5);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);

    this.scene.add(this.propsGroup);
    this.scene.add(this.structuresGroup);
    this.scene.add(this.actorsGroup);
    this.scene.add(this.fxGroup);
    this.scene.add(this.overlayGroup);

    // Merchant Airship floating sprite + shadow
    this.airshipGroup = new THREE.Group();
    const shipMat = new THREE.MeshBasicMaterial({
      map: this.atlas.sprites['airship'].texture,
      transparent: true,
      alphaTest: 0.1,
      side: THREE.DoubleSide,
    });
    const shipMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 3.3), shipMat);
    shipMesh.position.set(0, 6.2, 0);
    shipMesh.rotation.x = -0.35;
    const shipShadowMat = new THREE.MeshBasicMaterial({
      map: this.atlas.contactShadow,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const shipShadow = new THREE.Mesh(new THREE.CircleGeometry(2.8, 20), shipShadowMat);
    shipShadow.rotation.x = -Math.PI / 2;
    shipShadow.position.set(0, 0.03, 0);
    this.airshipGroup.add(shipMesh, shipShadow);
    this.airshipGroup.visible = false;
    this.scene.add(this.airshipGroup);

    // Hover & drag box indicators
    const cursorGeo = new THREE.PlaneGeometry(1, 1);
    cursorGeo.rotateX(-Math.PI / 2);
    this.hoverCursor = new THREE.Mesh(
      cursorGeo,
      new THREE.MeshBasicMaterial({
        color: '#e5b869',
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    this.hoverCursor.position.set(26, 0.035, 26);
    this.overlayGroup.add(this.hoverCursor);

    const dragGeo = new THREE.PlaneGeometry(1, 1);
    dragGeo.rotateX(-Math.PI / 2);
    this.dragBoxMesh = new THREE.Mesh(
      dragGeo,
      new THREE.MeshBasicMaterial({
        color: '#58e1f0',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    this.dragBoxMesh.visible = false;
    this.overlayGroup.add(this.dragBoxMesh);

    // Pooled GPU Particle Ring Buffer
    this.particlePosArr = new Float32Array(PARTICLE_COUNT * 3);
    this.particleColArr = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        r: 1,
        g: 1,
        b: 1,
      });
      this.particlePosArr[i * 3 + 1] = -50;
    }
    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePosArr, 3));
    this.particleGeo.setAttribute('color', new THREE.BufferAttribute(this.particleColArr, 3));
    const particleMat = new THREE.PointsMaterial({
      size: 0.24,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.particlePoints = new THREE.Points(this.particleGeo, particleMat);
    this.particlePoints.frustumCulled = false;
    this.fxGroup.add(this.particlePoints);

    // Center camera on Royal Boiler
    this.camTarget.set(world.width / 2, 0, world.height / 2);
    this.camDesiredTarget.copy(this.camTarget);
    this.rebuildTerrainCanvas(world);
    this.syncWorldMeshes(world, 0);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Start render loop
    this.lastTimestamp = performance.now();
    this.tick();
  }

  public focusTile(x: number, y: number): void {
    this.camDesiredTarget.set(x, 0, y);
  }

  public snapToGameplayCamera(): void {
    const w = this.cb.getWorld();
    const boiler = w.structures['s_royal_boiler'];
    const tx = boiler ? boiler.x : w.width / 2;
    const ty = boiler ? boiler.y : w.height / 2;
    this.camDesiredTarget.set(tx, 0, ty);
    this.camTarget.set(tx, 0, ty);
    this.camDesiredYaw = 0;
    this.camYaw = 0;
    this.camDesiredZoom = 20;
    this.camZoom = 20;
  }

  public forceTerrainRefresh(): void {
    this.lastTerrainHash = -1;
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.keysHeld.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.keysHeld.delete(e.code);
    };
    const onBlur = () => {
      this.keysHeld.clear();
      this.isDragging = false;
      this.isPanningDrag = false;
      this.dragBoxMesh.visible = false;
    };

    const getTileUnderPointer = (clientX: number, clientY: number): { x: number; y: number } | null => {
      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      if (!this.raycaster.ray.intersectPlane(this.groundPlane, this._hitVec)) return null;
      const world = this.cb.getWorld();
      const gx = Math.round(this._hitVec.x);
      const gy = Math.round(this._hitVec.z);
      if (!inBounds(gx, gy, world.width, world.height)) return null;
      return { x: gx, y: gy };
    };

    const onPointerMove = (e: PointerEvent) => {
      this.mouseClient.x = e.clientX;
      this.mouseClient.y = e.clientY;
      if (this.cb.getScreen() !== 'playing') return;

      if (this.isPanningDrag) {
        const dx = e.clientX - this.panLastClient.x;
        const dy = e.clientY - this.panLastClient.y;
        this.panLastClient.x = e.clientX;
        this.panLastClient.y = e.clientY;
        const scale = this.camZoom * 0.0022;
        const cos = Math.cos(this.camYaw);
        const sin = Math.sin(this.camYaw);
        this.camDesiredTarget.x -= (dx * cos - dy * sin) * scale;
        this.camDesiredTarget.z -= (dx * sin + dy * cos) * scale;
        this.clampCameraTarget();
        return;
      }

      const tile = getTileUnderPointer(e.clientX, e.clientY);
      if (!tile) return;
      this.hoverCursor.position.set(tile.x, 0.04, tile.y);
      this.cb.onHoverTile(tile.x, tile.y);

      if (this.isDragging && this.dragStart) {
        this.dragEnd = tile;
        const minX = Math.min(this.dragStart.x, tile.x);
        const maxX = Math.max(this.dragStart.x, tile.x);
        const minY = Math.min(this.dragStart.y, tile.y);
        const maxY = Math.max(this.dragStart.y, tile.y);
        const w = maxX - minX + 1;
        const h = maxY - minY + 1;
        this.dragBoxMesh.visible = true;
        this.dragBoxMesh.scale.set(w, 1, h);
        this.dragBoxMesh.position.set(minX + (w - 1) * 0.5, 0.045, minY + (h - 1) * 0.5);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (this.cb.getScreen() !== 'playing') return;
      if (e.button === 1) {
        this.isPanningDrag = true;
        this.panLastClient = { x: e.clientX, y: e.clientY };
        return;
      }
      const tile = getTileUnderPointer(e.clientX, e.clientY);
      if (!tile) return;

      const tool = this.cb.getTool();
      if (e.button === 0 && (tool.kind === 'order' || tool.kind === 'zone' || tool.kind === 'floor' || (tool.kind === 'build' && (tool.structureType === 'copper_pipe' || tool.structureType === 'wall_timber' || tool.structureType === 'wall_stone')))) {
        this.isDragging = true;
        this.dragStart = tile;
        this.dragEnd = tile;
        this.dragBoxMesh.visible = true;
        this.dragBoxMesh.scale.set(1, 1, 1);
        this.dragBoxMesh.position.set(tile.x, 0.045, tile.y);
      } else {
        this.cb.onTileClick(tile.x, tile.y, e.button, e.shiftKey);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 1) {
        this.isPanningDrag = false;
        return;
      }
      if (this.isDragging && this.dragStart) {
        const end = this.dragEnd ?? this.dragStart;
        this.isDragging = false;
        this.dragBoxMesh.visible = false;
        if (this.dragStart.x === end.x && this.dragStart.y === end.y) {
          this.cb.onTileClick(end.x, end.y, 0, e.shiftKey);
        } else {
          this.cb.onTileDrag(this.dragStart.x, this.dragStart.y, end.x, end.y);
        }
        this.dragStart = null;
        this.dragEnd = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (this.cb.getScreen() !== 'playing') return;
      e.preventDefault();
      this.camDesiredZoom = THREE.MathUtils.clamp(this.camDesiredZoom + e.deltaY * 0.015, 11, 34);
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onContextLost = (e: Event) => e.preventDefault();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('webglcontextlost', onContextLost);

    this.unbindEvents = () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('webglcontextlost', onContextLost);
    };
  }

  private unbindEvents: () => void = () => {};

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private clampCameraTarget(): void {
    const w = this.cb.getWorld();
    this.camDesiredTarget.x = THREE.MathUtils.clamp(this.camDesiredTarget.x, 3, w.width - 4);
    this.camDesiredTarget.z = THREE.MathUtils.clamp(this.camDesiredTarget.z, 3, w.height - 4);
  }

  // =========================================================================
  // MAIN LOOP WITH SOFTWARE-WEBGL FENCE PACING
  // =========================================================================

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;

    this.cb.onTickFrame(dt);

    const world = this.cb.getWorld();
    const screen = this.cb.getScreen();

    this.updateCamera(dt, screen, world);
    this.updateLightingAndSky(world);
    this.maybeRefreshTerrain(world);
    this.syncWorldMeshes(world, dt);
    this.updateParticles(world, dt);

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateCamera(dt: number, screen: GameScreen, world: WorldState): void {
    if (screen === 'title') {
      this.titleOrbitAngle += dt * 0.14;
      const boiler = world.structures['s_royal_boiler'];
      const cx = boiler ? boiler.x : world.width / 2;
      const cy = boiler ? boiler.y : world.height / 2;
      // Offset camera target left so the Royal Boiler, Forge, Pipes & Crew frame cleanly on the unobstructed right half
      const tx = cx - 4.4 + Math.cos(this.titleOrbitAngle) * 1.4;
      const tz = cy + 0.4 + Math.sin(this.titleOrbitAngle) * 1.1;
      this.camTarget.set(tx, 0, tz);
      this.camYaw = Math.sin(this.titleOrbitAngle * 0.6) * 0.18;
      this.camZoom = 17.5;
      this.hoverCursor.visible = false;
    } else {
      this.hoverCursor.visible = screen === 'playing';
      const panSpeed = this.camZoom * 0.75 * dt;
      let moveX = 0;
      let moveZ = 0;

      if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) moveZ -= 1;
      if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) moveZ += 1;
      if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) moveX -= 1;
      if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) moveX += 1;

      if (this.cb.getEdgePan() && screen === 'playing' && this.mouseClient.x >= 0) {
        const margin = 16;
        if (this.mouseClient.x < margin) moveX -= 0.7;
        if (this.mouseClient.x > window.innerWidth - margin) moveX += 0.7;
        if (this.mouseClient.y < margin + 48) moveZ -= 0.7;
        if (this.mouseClient.y > window.innerHeight - margin - 52) moveZ += 0.7;
      }

      if (moveX !== 0 || moveZ !== 0) {
        const cos = Math.cos(this.camYaw);
        const sin = Math.sin(this.camYaw);
        this.camDesiredTarget.x += (moveX * cos + moveZ * sin) * panSpeed;
        this.camDesiredTarget.z += (-moveX * sin + moveZ * cos) * panSpeed;
        this.clampCameraTarget();
      }

      if (this.keysHeld.has('KeyQ')) this.camDesiredYaw = THREE.MathUtils.clamp(this.camDesiredYaw - dt * 1.1, -0.62, 0.62);
      if (this.keysHeld.has('KeyE')) this.camDesiredYaw = THREE.MathUtils.clamp(this.camDesiredYaw + dt * 1.1, -0.62, 0.62);

      const alpha = 1 - Math.exp(-10 * dt);
      this.camTarget.lerp(this.camDesiredTarget, alpha);
      this.camZoom = THREE.MathUtils.lerp(this.camZoom, this.camDesiredZoom, alpha);
      this.camYaw = THREE.MathUtils.lerp(this.camYaw, this.camDesiredYaw, alpha);
    }

    // 64 deg pitch from horizontal: crisp RimWorld top-down readability with full HD-2D sprite presence
    const pitchRad = THREE.MathUtils.degToRad(64);
    const horiz = Math.cos(pitchRad) * this.camZoom;
    const height = Math.sin(pitchRad) * this.camZoom;

    this._camPos.set(
      this.camTarget.x + Math.sin(this.camYaw) * horiz,
      height,
      this.camTarget.z + Math.cos(this.camYaw) * horiz
    );
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this.camTarget);
  }

  private updateLightingAndSky(world: WorldState): void {
    const h = world.hour;
    // Daylight factor 0 (midnight) .. 1 (noon)
    const sunAngle = ((h - 6) / 24) * Math.PI * 2;
    const dayFactor = THREE.MathUtils.clamp(Math.sin(sunAngle) * 1.35 + 0.15, 0, 1);
    const dawnDusk = Math.exp(-Math.pow((h - 6.5) / 1.8, 2)) + Math.exp(-Math.pow((h - 18.5) / 1.8, 2));

    if (world.weather === 'AetherStorm') {
      this._skyColor.set('#142530');
    } else if (dayFactor > 0.5) {
      this._skyColor.set(world.season === 'Winter' ? '#2c3d4a' : '#263842');
    } else {
      this._skyColor.set('#0e141f');
    }
    (this.scene.background as THREE.Color).copy(this._skyColor);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this._skyColor);
    }

    this._sunColor.set(dawnDusk > 0.35 ? '#ffb973' : dayFactor > 0.25 ? '#fff1d4' : '#7ea7d8');
    this.sunLight.color.copy(this._sunColor);
    this.sunLight.intensity = 0.48 + dayFactor * 1.12;
    this.hemiLight.intensity = 0.42 + dayFactor * 0.45;

    // Move shadow-casting directional sun relative to camera target
    this.sunLight.position.set(
      this.camTarget.x + Math.cos(sunAngle) * 18,
      24 + dayFactor * 14,
      this.camTarget.z + 12
    );
    this.sunLight.target.position.copy(this.camTarget);
    this.sunLight.target.updateMatrixWorld();

    // Update up to 6 dynamic HD-2D PointLights around glowing structures closest to camera
    const glowSources: Array<{ x: number; y: number; color: string; intensity: number; dist: number }> = [];
    for (const s of Object.values(world.structures)) {
      if (!s.built || !s.powered) continue;
      const def = STRUCTURE_DEFS[s.type];
      if (!def.lightColor) continue;
      const d = Math.hypot(s.x - this.camTarget.x, s.y - this.camTarget.z);
      if (d > 24) continue;
      glowSources.push({
        x: s.x,
        y: s.y,
        color: def.lightColor === 'cyan' ? '#4de5f5' : '#ff9f43',
        intensity: (1.2 + (1 - dayFactor) * 2.2) * (s.type === 'royal_boiler' || s.type === 'citadel_beacon' ? 1.4 : 1.0),
        dist: d,
      });
    }
    glowSources.sort((a, b) => a.dist - b.dist);

    for (let i = 0; i < this.pointLights.length; i++) {
      const pl = this.pointLights[i];
      const src = glowSources[i];
      if (src) {
        pl.position.set(src.x, 1.8, src.y);
        pl.color.set(src.color);
        pl.intensity = src.intensity;
      } else {
        pl.intensity = 0;
      }
    }
  }

  private maybeRefreshTerrain(world: WorldState): void {
    // Re-bake terrain canvas when season, orders, zones, floors, or water shimmer changes
    const waterBeat = Math.floor(world.tickCount / 18) % 2;
    let hash = waterBeat * 7 + (world.season === 'Winter' ? 100 : world.season === 'Autumn' ? 200 : 0);
    for (let i = 0; i < world.tiles.length; i += 3) {
      const t = world.tiles[i];
      hash = (hash * 31 + (t.floor !== 'none' ? 3 : 0) + (t.zone !== 'none' ? 5 : 0) + (t.order !== 'none' ? 11 : 0) + (t.roomId > 0 ? 17 : 0)) | 0;
    }
    if (hash !== this.lastTerrainHash || world.season !== this.lastTerrainSeason) {
      this.lastTerrainHash = hash;
      this.lastTerrainSeason = world.season;
      this.rebuildTerrainCanvas(world);
    }
  }

  private rebuildTerrainCanvas(world: WorldState): void {
    const ctx = this.terrainCtx;
    const isWinter = world.season === 'Winter';
    const isAutumn = world.season === 'Autumn';
    const waterShift = (Math.floor(world.tickCount / 18) % 2) * 2;

    for (let i = 0; i < world.tiles.length; i++) {
      const t = world.tiles[i];
      const dx = t.x * TILE_PX;
      const dy = t.y * TILE_PX;

      let tileKey: string = t.terrain;
      if (t.floor === 'wood_floor') tileKey = 'wood_floor';
      else if (t.floor === 'stone_floor') tileKey = 'stone_floor';
      else if (t.terrain === 'grass' || t.terrain === 'grass_lush') {
        if (isWinter) tileKey = 'grass_winter';
        else if (isAutumn) tileKey = 'grass_autumn';
      }

      const img = this.atlas.tiles[tileKey] ?? this.atlas.tiles['grass'];
      ctx.drawImage(img, dx, dy);

      // Subtle animated water shimmer highlight
      if ((t.terrain === 'water_shallow' || t.terrain === 'water_deep') && (t.x + t.y) % 2 === 0) {
        ctx.fillStyle = 'rgba(180, 240, 255, 0.22)';
        ctx.fillRect(dx + 3 + waterShift, dy + 6, 5, 1);
      }

      // Indoor room subtle warm floor tint
      if (t.roomId > 0 && t.floor === 'none') {
        ctx.fillStyle = 'rgba(229, 184, 105, 0.08)';
        ctx.fillRect(dx, dy, TILE_PX, TILE_PX);
      }

      // Zones
      if (t.zone === 'stockpile') {
        ctx.fillStyle = 'rgba(229, 184, 105, 0.22)';
        ctx.fillRect(dx + 1, dy + 1, TILE_PX - 2, TILE_PX - 2);
        ctx.strokeStyle = 'rgba(229, 184, 105, 0.65)';
        ctx.strokeRect(dx + 0.5, dy + 0.5, TILE_PX - 1, TILE_PX - 1);
      } else if (t.zone === 'grow_wheat') {
        ctx.fillStyle = 'rgba(196, 178, 72, 0.22)';
        ctx.fillRect(dx + 1, dy + 1, TILE_PX - 2, TILE_PX - 2);
      } else if (t.zone === 'grow_herbs') {
        ctx.fillStyle = 'rgba(72, 206, 176, 0.22)';
        ctx.fillRect(dx + 1, dy + 1, TILE_PX - 2, TILE_PX - 2);
      }

      // Orders marker
      if (t.order !== 'none') {
        ctx.strokeStyle =
          t.order === 'chop'
            ? '#74d66b'
            : t.order === 'mine'
            ? '#f0b856'
            : t.order === 'harvest'
            ? '#58e1f0'
            : '#eb5959';
        ctx.lineWidth = 2;
        ctx.strokeRect(dx + 2, dy + 2, TILE_PX - 4, TILE_PX - 4);
        ctx.lineWidth = 1;
      }
    }

    this.terrainTexture.needsUpdate = true;
  }

  private syncWorldMeshes(world: WorldState, dt: number): void {
    // 1. Sync Natural Props
    const seenProps = new Set<string>();
    const seasonSuffix =
      world.season === 'Winter' ? '_winter' : world.season === 'Autumn' ? '_autumn' : '';

    for (let i = 0; i < world.tiles.length; i++) {
      const t = world.tiles[i];
      if (t.prop === 'none') continue;
      const key = `${t.x}_${t.y}_${t.prop}${t.prop === 'tree_pine' || t.prop === 'tree_oak' ? seasonSuffix : ''}`;
      seenProps.add(key);

      let obj = this.propMeshes.get(key);
      if (!obj) {
        const spriteKey =
          t.prop === 'tree_pine' || t.prop === 'tree_oak' ? `${t.prop}${seasonSuffix}` : t.prop;
        const spr = this.atlas.sprites[spriteKey] ?? this.atlas.sprites['supply_crate'];
        const isTall = t.prop === 'tree_pine' || t.prop === 'tree_oak' || t.prop === 'ruin_monolith';
        const mat = new THREE.MeshStandardMaterial({
          map: spr.texture,
          color: 0xffffff,
          transparent: true,
          alphaTest: 0.45,
          roughness: 0.85,
          metalness: t.prop === 'vein_aether' || t.prop === 'ruin_monolith' ? 0.25 : 0.05,
          emissive: t.prop === 'vein_aether' || t.prop === 'ruin_monolith' ? new THREE.Color('#279eb3') : new THREE.Color('#000000'),
          emissiveIntensity: t.prop === 'vein_aether' || t.prop === 'ruin_monolith' ? 0.55 : 0,
          side: THREE.DoubleSide,
        });
        const grp = new THREE.Group();
        const mesh = new THREE.Mesh(isTall ? this.tallSpriteGeo : this.spritePlaneGeo, mat);
        mesh.position.y = isTall ? 0.88 : 0.62;
        mesh.rotation.order = 'YXZ';
        mesh.castShadow = !this.isSoftwareGl;
        mesh.receiveShadow = true;

        const sh = new THREE.Mesh(
          this.shadowGeo,
          new THREE.MeshBasicMaterial({ map: this.atlas.contactShadow, transparent: true, opacity: 0.42, depthWrite: false })
        );
        sh.rotation.x = -Math.PI / 2;
        sh.position.y = 0.015;
        grp.add(sh, mesh);
        grp.position.set(t.x, 0, t.y);
        this.propsGroup.add(grp);
        this.propMeshes.set(key, grp);
        obj = grp;
      }

      // Billboard upright towards camera yaw + pitch tilt + crop growth scaling
      obj.children[1].rotation.set(-0.78, this.camYaw, 0);
      if (t.prop === 'crop_wheat' || t.prop === 'crop_herbs') {
        const sc = 0.45 + t.propGrowth * 0.55;
        obj.children[1].scale.set(sc, sc, 1);
      }
    }

    for (const [key, obj] of this.propMeshes.entries()) {
      if (!seenProps.has(key)) {
        this.propsGroup.remove(obj);
        this.propMeshes.delete(key);
      }
    }

    // 2. Sync Structures (3D walls, auto-connecting copper pipes, composite machines & sprites)
    const seenStructs = new Set<string>();
    for (const s of Object.values(world.structures)) {
      const pipeMask = s.type === 'copper_pipe' ? this.getPipeBitmask(world, s.x, s.y) : 0;
      const cacheKey = `${s.id}_${s.built ? '1' : '0'}_${s.powered ? 'p' : 'u'}_${pipeMask}`;
      seenStructs.add(cacheKey);

      let obj = this.structMeshes.get(cacheKey);
      if (!obj) {
        obj = this.createStructureObject(s, pipeMask);
        obj.position.set(s.x, 0, s.y);
        this.structuresGroup.add(obj);
        this.structMeshes.set(cacheKey, obj);
      }

      // Billboard sprite children if present
      if (obj.userData.billboardMesh) {
        (obj.userData.billboardMesh as THREE.Object3D).rotation.set(-0.78, this.camYaw, 0);
      }
    }

    for (const [key, obj] of this.structMeshes.entries()) {
      if (!seenStructs.has(key)) {
        this.structuresGroup.remove(obj);
        this.structMeshes.delete(key);
      }
    }

    // 3. Sync Colonists & Enemies
    const selectedIds = new Set(this.cb.getSelectedColonistIds());
    const seenActors = new Set<string>();

    for (const c of world.colonists) {
      if (!c.alive || c.onExpedition) continue;
      seenActors.add(c.id);
      let rec = this.actorMeshes.get(c.id);
      if (!rec) {
        rec = this.createActorObject(true, c.role);
        this.actorsGroup.add(rec.group);
        this.actorMeshes.set(c.id, rec);
      }
      const stepFrame = Math.floor(c.animTime) % 2 === 0 ? 0 : 1;
      const tex = this.atlas.sprites[`col_${c.role}_${stepFrame}`]?.texture;
      if (tex && rec.spriteMat.map !== tex) {
        rec.spriteMat.map = tex;
        rec.spriteMat.needsUpdate = true;
      }
      const bob = c.path.length > 0 ? Math.abs(Math.sin(c.animTime * 2.2)) * 0.1 : 0;
      rec.group.position.set(c.x, 0, c.y);
      const body = rec.group.children[1];
      body.position.y = 0.66 + bob;
      body.rotation.set(-0.78, this.camYaw, c.swingTimer > 0 ? Math.sin(c.swingTimer * 24) * 0.25 : 0);
      body.scale.x = c.facing === 'w' ? -1 : 1;

      rec.spriteMat.color.set(c.hitFlash > 0.1 ? '#ff9c9c' : c.mentalBreak !== 'none' ? '#ffcf80' : '#ffffff');

      const hpPct = Math.max(0.02, c.hp / c.maxHp);
      rec.hpBar.visible = hpPct < 0.99 || c.drafted;
      rec.hpBar.scale.x = hpPct;
      (rec.hpBar.material as THREE.MeshBasicMaterial).color.set(hpPct > 0.5 ? '#5be37d' : hpPct > 0.25 ? '#f0b84f' : '#eb5252');

      const isSel = selectedIds.has(c.id);
      rec.ring.visible = isSel || c.drafted;
      (rec.ring.material as THREE.MeshBasicMaterial).color.set(c.drafted ? '#58e1f0' : '#e5b869');

      if (rec.rangeRing) {
        rec.rangeRing.visible = isSel && c.drafted;
        if (rec.rangeRing.visible) {
          const rng = WEAPONS[c.weaponId]?.range ?? 2;
          rec.rangeRing.scale.set(rng, rng, 1);
        }
      }
    }

    for (const e of world.enemies) {
      seenActors.add(e.id);
      let rec = this.actorMeshes.get(e.id);
      if (!rec) {
        rec = this.createActorObject(false, e.kind);
        this.actorsGroup.add(rec.group);
        this.actorMeshes.set(e.id, rec);
      }
      const stepFrame = Math.floor(e.animTime) % 2 === 0 ? 0 : 1;
      const tex = this.atlas.sprites[`en_${e.kind}_${stepFrame}`]?.texture;
      if (tex && rec.spriteMat.map !== tex) {
        rec.spriteMat.map = tex;
        rec.spriteMat.needsUpdate = true;
      }
      rec.group.position.set(e.x, 0, e.y);
      const body = rec.group.children[1];
      if (!e.alive) {
        // KO topple/dissolve transition
        const koRatio = Math.max(0, e.koTimer / 0.45);
        body.position.y = 0.28;
        body.rotation.set(-0.78, this.camYaw, Math.PI * 0.45);
        rec.spriteMat.opacity = koRatio;
        rec.hpBar.visible = false;
        rec.ring.visible = false;
      } else {
        const bob = e.path.length > 0 ? Math.abs(Math.sin(e.animTime * 2.2)) * 0.1 : 0;
        body.position.y = 0.66 + bob;
        body.rotation.set(-0.78, this.camYaw, 0);
        body.scale.x = e.facing === 'w' ? -1 : 1;
        rec.spriteMat.opacity = 1;
        rec.spriteMat.color.set(e.hitFlash > 0.1 ? '#ffffff' : e.windupTimer > 0 ? '#ff9966' : '#ffffff');

        const hpPct = Math.max(0.02, e.hp / e.maxHp);
        rec.hpBar.visible = true;
        rec.hpBar.scale.x = hpPct;
        (rec.hpBar.material as THREE.MeshBasicMaterial).color.set('#e84d4d');

        // Attack telegraph ground ring when winding up
        rec.ring.visible = e.windupTimer > 0;
        (rec.ring.material as THREE.MeshBasicMaterial).color.set('#ff6b4a');
      }
    }

    for (const [id, rec] of this.actorMeshes.entries()) {
      if (!seenActors.has(id)) {
        this.actorsGroup.remove(rec.group);
        this.actorMeshes.delete(id);
      }
    }

    // 4. Sync Projectiles
    const seenProjs = new Set<string>();
    for (const p of world.projectiles) {
      seenProjs.add(p.id);
      let mesh = this.projMeshes.get(p.id);
      if (!mesh) {
        const col =
          p.kind === 'arcane'
            ? '#64f0ff'
            : p.kind === 'musket' || p.kind === 'turret'
            ? '#ffcf6b'
            : p.kind === 'slash'
            ? '#ffffff'
            : '#e0b878';
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(p.kind === 'arcane' ? 0.16 : 0.1, 8, 8),
          new THREE.MeshBasicMaterial({ color: col })
        );
        this.fxGroup.add(mesh);
        this.projMeshes.set(p.id, mesh);
      }
      mesh.position.set(p.x, 0.72, p.y);
    }
    for (const [id, mesh] of this.projMeshes.entries()) {
      if (!seenProjs.has(id)) {
        this.fxGroup.remove(mesh);
        this.projMeshes.delete(id);
      }
    }

    // 5. Merchant Airship
    this.airshipGroup.visible = world.merchant.active;
    if (world.merchant.active) {
      this.airshipGroup.position.set(
        world.merchant.x,
        Math.sin(performance.now() * 0.002) * 0.25,
        world.merchant.y
      );
      this.airshipGroup.children[0].rotation.y = this.camYaw;
    }

    void dt;
  }

  private getPipeBitmask(world: WorldState, x: number, y: number): number {
    let mask = 0;
    const check = (nx: number, ny: number, bit: number) => {
      if (!inBounds(nx, ny, world.width, world.height)) return;
      const t = world.tiles[tileIndex(nx, ny, world.width)];
      if (!t.structureId) return;
      const s = world.structures[t.structureId];
      if (s && STRUCTURE_DEFS[s.type].conductsGrid) mask |= bit;
    };
    check(x, y - 1, 1); // N
    check(x + 1, y, 2); // E
    check(x, y + 1, 4); // S
    check(x - 1, y, 8); // W
    return mask;
  }

  private createStructureObject(s: Structure, pipeMask: number): THREE.Object3D {
    const grp = new THREE.Group();
    const opacity = s.built ? 1.0 : 0.48;
    const isTransparent = !s.built;

    // 3D Architectural Walls & Doors
    if (s.type === 'wall_timber' || s.type === 'wall_stone' || s.type === 'gate_door') {
      const tex = this.atlas.sprites[s.type].texture;
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        color: s.built ? 0xffffff : 0x7fd8ff,
        roughness: s.type === 'wall_stone' ? 0.85 : 0.78,
        metalness: 0.08,
        transparent: isTransparent,
        opacity,
      });
      const wall = new THREE.Mesh(this.wallGeo, mat);
      wall.position.y = s.type === 'gate_door' ? 0.42 : 0.46;
      if (s.type === 'gate_door') wall.scale.set(0.95, 0.85, 0.35);
      wall.castShadow = !this.isSoftwareGl && s.built;
      wall.receiveShadow = true;

      const capMat = new THREE.MeshStandardMaterial({
        color: s.type === 'wall_stone' ? '#8c94a3' : '#9c6b3e',
        roughness: 0.7,
        metalness: 0.15,
        transparent: isTransparent,
        opacity,
      });
      const cap = new THREE.Mesh(this.wallCapGeo, capMat);
      cap.position.y = s.type === 'gate_door' ? 0.84 : 0.94;
      if (s.type === 'gate_door') cap.scale.set(0.98, 0.8, 0.42);
      grp.add(wall, cap);
      return grp;
    }

    // Auto-connecting 3D Copper Steam-Aether Pipes!
    if (s.type === 'copper_pipe') {
      const pipeMat = new THREE.MeshStandardMaterial({
        color: s.powered ? '#d98c4a' : '#855834',
        roughness: 0.35,
        metalness: 0.78,
        emissive: s.powered ? new THREE.Color('#2ca8bf') : new THREE.Color('#000000'),
        emissiveIntensity: s.powered ? 0.35 : 0,
        transparent: isTransparent,
        opacity,
      });
      const hub = new THREE.Mesh(this.pipeCoreGeo, pipeMat);
      hub.position.y = 0.13;
      grp.add(hub);

      const addArm = (rx: number, rz: number, ox: number, oz: number) => {
        const arm = new THREE.Mesh(this.pipeArmGeo, pipeMat);
        arm.rotation.set(rx, 0, rz);
        arm.position.set(ox, 0.13, oz);
        grp.add(arm);
      };
      if (pipeMask & 1) addArm(Math.PI / 2, 0, 0, -0.26); // N
      if (pipeMask & 2) addArm(0, Math.PI / 2, 0.26, 0); // E
      if (pipeMask & 4) addArm(Math.PI / 2, 0, 0, 0.26); // S
      if (pipeMask & 8) addArm(0, Math.PI / 2, -0.26, 0); // W
      return grp;
    }

    // Composite HD-2D Machinery & Furniture (Grounded plinth + hi-bit pixel sprite + glowing status detail)
    const spr = this.atlas.sprites[s.type] ?? this.atlas.sprites['supply_crate'];
    const isHero = s.type === 'royal_boiler' || s.type === 'skyship_drydock' || s.type === 'citadel_beacon';
    const def = STRUCTURE_DEFS[s.type];

    // Grounded stone/brass plinth base
    const baseMat = new THREE.MeshStandardMaterial({
      color: isHero ? '#595f6e' : '#4a4e59',
      roughness: 0.85,
      metalness: 0.22,
      transparent: isTransparent,
      opacity: opacity * 0.9,
    });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(isHero ? 1.15 : 0.86, 0.1, isHero ? 1.15 : 0.86), baseMat);
    plinth.position.y = 0.05;
    plinth.receiveShadow = true;
    grp.add(plinth);

    const spriteMat = new THREE.MeshStandardMaterial({
      map: spr.texture,
      color: s.built ? 0xffffff : 0x85dcff,
      transparent: true,
      alphaTest: 0.35,
      opacity,
      roughness: 0.65,
      metalness: 0.2,
      emissive:
        s.built && s.powered && def.lightColor
          ? new THREE.Color(def.lightColor === 'cyan' ? '#2cb5c9' : '#c96d24')
          : new THREE.Color('#000000'),
      emissiveIntensity: s.built && s.powered && def.lightColor ? 0.42 : 0,
      side: THREE.DoubleSide,
    });

    const bill = new THREE.Mesh(isHero ? this.tallSpriteGeo : this.spritePlaneGeo, spriteMat);
    bill.position.y = isHero ? 0.96 : 0.66;
    bill.rotation.order = 'YXZ';
    bill.castShadow = !this.isSoftwareGl && s.built;
    grp.add(bill);
    grp.userData.billboardMesh = bill;

    return grp;
  }

  private createActorObject(isColonist: boolean, roleOrKind: string) {
    const group = new THREE.Group();

    const shadow = new THREE.Mesh(
      this.shadowGeo,
      new THREE.MeshBasicMaterial({ map: this.atlas.contactShadow, transparent: true, opacity: 0.48, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;

    const sprKey = isColonist ? `col_${roleOrKind}_0` : `en_${roleOrKind}_0`;
    const spriteMat = new THREE.MeshBasicMaterial({
      map: this.atlas.sprites[sprKey]?.texture ?? this.atlas.sprites['col_Artificer_0'].texture,
      transparent: true,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
    });
    const body = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 1.28), spriteMat);
    body.position.y = 0.66;
    body.rotation.order = 'YXZ';

    const hpBar = new THREE.Mesh(
      new THREE.PlaneGeometry(0.75, 0.1),
      new THREE.MeshBasicMaterial({ color: '#5be37d', side: THREE.DoubleSide })
    );
    hpBar.position.y = 1.44;
    hpBar.rotation.x = -0.82;
    hpBar.visible = false;

    const ring = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({ color: '#e5b869', side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    ring.visible = false;

    let rangeRing: THREE.Mesh | undefined;
    if (isColonist) {
      rangeRing = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.0, 32),
        new THREE.MeshBasicMaterial({ color: '#58e1f0', side: THREE.DoubleSide, transparent: true, opacity: 0.35, depthWrite: false })
      );
      rangeRing.rotation.x = -Math.PI / 2;
      rangeRing.position.y = 0.03;
      rangeRing.visible = false;
      group.add(shadow, body, hpBar, ring, rangeRing);
    } else {
      group.add(shadow, body, hpBar, ring);
    }

    return { group, spriteMat, hpBar, ring, rangeRing };
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    r: number,
    g: number,
    b: number
  ): void {
    const slot = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.r = r;
    slot.g = g;
    slot.b = b;
  }

  private updateParticles(world: WorldState, dt: number): void {
    // Emit rising white boiler steam, forge embers & glowing cyan aether motes
    for (const s of Object.values(world.structures)) {
      if (!s.built || !s.powered) continue;
      if ((s.type === 'royal_boiler' || s.type === 'brass_boiler') && Math.random() < dt * 8) {
        this.spawnParticle(
          s.x + (Math.random() - 0.5) * 0.3,
          1.35,
          s.y + (Math.random() - 0.5) * 0.3,
          (Math.random() - 0.5) * 0.25,
          1.1 + Math.random() * 0.5,
          (Math.random() - 0.5) * 0.25,
          1.3,
          0.92,
          0.95,
          0.98
        );
      } else if ((s.type === 'steam_forge' || s.type === 'campfire') && Math.random() < dt * 5) {
        this.spawnParticle(
          s.x + (Math.random() - 0.5) * 0.4,
          0.7,
          s.y + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 0.35,
          0.85,
          (Math.random() - 0.5) * 0.35,
          0.95,
          1.0,
          0.62,
          0.22
        );
      } else if ((s.type === 'aether_condenser' || s.type === 'alchemy_lab' || s.type === 'citadel_beacon') && Math.random() < dt * 5) {
        this.spawnParticle(
          s.x + (Math.random() - 0.5) * 0.7,
          0.6,
          s.y + (Math.random() - 0.5) * 0.7,
          (Math.random() - 0.5) * 0.2,
          0.7,
          (Math.random() - 0.5) * 0.2,
          1.4,
          0.35,
          0.9,
          0.98
        );
      }
    }

    // Weather precipitation particles around camera target
    if (world.weather === 'Rain' || world.weather === 'Snowstorm' || world.weather === 'AetherStorm') {
      const rate = world.weather === 'Snowstorm' ? 28 : 22;
      for (let k = 0; k < Math.ceil(rate * dt); k++) {
        const px = this.camTarget.x + (Math.random() - 0.5) * 26;
        const pz = this.camTarget.z + (Math.random() - 0.5) * 22;
        if (world.weather === 'Snowstorm') {
          this.spawnParticle(px, 11, pz, 0.7, -3.2, 0.3, 3.2, 0.92, 0.96, 1.0);
        } else if (world.weather === 'Rain') {
          this.spawnParticle(px, 12, pz, 0.4, -12, 0.2, 1.0, 0.62, 0.78, 0.92);
        } else {
          this.spawnParticle(px, 9, pz, (Math.random() - 0.5) * 1.2, -1.8, (Math.random() - 0.5) * 1.2, 2.5, 0.45, 0.92, 1.0);
        }
      }
    }

    // Step all particles in place (zero GC)
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.particlePosArr[i * 3 + 1] = -50;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      this.particlePosArr[i * 3] = p.x;
      this.particlePosArr[i * 3 + 1] = p.y;
      this.particlePosArr[i * 3 + 2] = p.z;
      const fade = p.life / p.maxLife;
      this.particleColArr[i * 3] = p.r * fade;
      this.particleColArr[i * 3 + 1] = p.g * fade;
      this.particleColArr[i * 3 + 2] = p.b * fade;
    }

    (this.particleGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.particleGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unbindEvents();
    this.resizeObserver.disconnect();
    this.atlas.dispose();
    this.terrainTexture.dispose();
    this.wallGeo.dispose();
    this.wallCapGeo.dispose();
    this.pipeCoreGeo.dispose();
    this.pipeArmGeo.dispose();
    this.shadowGeo.dispose();
    this.ringGeo.dispose();
    this.spritePlaneGeo.dispose();
    this.tallSpriteGeo.dispose();
    this.particleGeo.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
