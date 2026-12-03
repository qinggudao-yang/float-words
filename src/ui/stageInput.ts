import type { BoardCamera } from '../engine/camera';
import type { GalleryRenderer } from '../engine/rendererTypes';

export interface StageInputOptions {
  stageEl: HTMLElement;
  camera: BoardCamera;
  renderer: GalleryRenderer;
  hasModal: () => boolean;
  hasWordOpen: () => boolean;
  hasPassageOpen: () => boolean;
  onPointerHover: (x: number, y: number, hoveredId: string | null) => void;
  onWordClick: (wordId: string) => void;
  onFrameWorld: () => void;
  onStepWord: (delta: -1 | 1) => void;
  onCloseSheets: () => void;
  onClosePopovers?: () => void;
  onActivity: () => void;
}

export function bindStageInteractions(opts: StageInputOptions): void {
  const { stageEl, camera, renderer } = opts;

  let dragMoved = false;
  let downPointerId = -1;
  let downWordId: string | null = null;
  let downX = 0;
  let downY = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let lastPointerTime = 0;

  stageEl.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || opts.hasModal() || downPointerId !== -1) return;
    if (ev.target instanceof Element && ev.target.closest('button')) return;
    dragMoved = false;
    downPointerId = ev.pointerId;
    downX = ev.clientX;
    downY = ev.clientY;
    lastPointerX = ev.clientX;
    lastPointerY = ev.clientY;
    lastPointerTime = performance.now();
    downWordId = renderer.hitTest(ev.clientX, ev.clientY);
    opts.onActivity();
  });

  window.addEventListener('pointermove', (ev) => {
    if (downPointerId !== -1 && ev.pointerId !== downPointerId) return;
    opts.onActivity();

    if (!opts.hasModal() && !dragMoved) {
      const hoveredId = renderer.hitTest(ev.clientX, ev.clientY);
      stageEl.classList.toggle('is-hovering-word', Boolean(hoveredId));
      opts.onPointerHover(ev.clientX, ev.clientY, hoveredId);
    } else {
      opts.onPointerHover(ev.clientX, ev.clientY, null);
    }

    if (downPointerId === -1) return;

    const dx = ev.clientX - lastPointerX;
    const dy = ev.clientY - lastPointerY;
    if (!dragMoved && Math.hypot(ev.clientX - downX, ev.clientY - downY) > 5) {
      dragMoved = true;
      stageEl.classList.add('is-dragging');
      stageEl.classList.remove('is-hovering-word');
      try {
        stageEl.setPointerCapture(downPointerId);
      } catch {
        // 测试合成鼠标事件可能无真实 pointerId
      }
      camera.beginDrag();
    }

    if (dragMoved) {
      const now = performance.now();
      const dtSec = (now - lastPointerTime) / 1000;
      lastPointerX = ev.clientX;
      lastPointerY = ev.clientY;
      lastPointerTime = now;
      camera.dragBy(dx, dy, dtSec);
    }
  });

  function finishPointer(ev: PointerEvent, canceled: boolean): void {
    if (ev.pointerId !== downPointerId) return;
    downPointerId = -1;
    stageEl.classList.remove('is-dragging');

    if (dragMoved) {
      if (stageEl.hasPointerCapture(ev.pointerId)) stageEl.releasePointerCapture(ev.pointerId);
      camera.endDrag();
    } else if (!canceled && downWordId && !opts.hasModal()) {
      opts.onWordClick(downWordId);
    }

    downWordId = null;
    dragMoved = false;
  }

  window.addEventListener('pointerup', (ev) => finishPointer(ev, false));
  window.addEventListener('pointercancel', (ev) => finishPointer(ev, true));

  stageEl.addEventListener(
    'wheel',
    (ev) => {
      if (opts.hasModal()) return;
      ev.preventDefault();
      opts.onActivity();

      if (ev.ctrlKey || ev.metaKey) {
        camera.zoomAt(ev.clientX, ev.clientY, -ev.deltaY * 0.0082);
      } else if (Math.abs(ev.deltaX) > 2) {
        camera.panByScreen(ev.deltaX, ev.deltaY);
      } else {
        const clampedStep =
          -Math.sign(ev.deltaY) * Math.min(0.22, Math.abs(ev.deltaY) * 0.00155);
        camera.zoomAt(ev.clientX, ev.clientY, clampedStep);
      }
    },
    { passive: false },
  );

  stageEl.addEventListener('dblclick', (ev) => {
    if (opts.hasModal() || renderer.hitTest(ev.clientX, ev.clientY)) return;
    opts.onActivity();
    const curZ = camera.getState().zoom;
    if (curZ < 1.35) camera.zoomAt(ev.clientX, ev.clientY, Math.log(1.85));
    else opts.onFrameWorld();
  });

  window.addEventListener('keydown', (ev) => {
    opts.onActivity();
    if (ev.key === 'Escape') {
      if (opts.hasModal()) opts.onCloseSheets();
      else opts.onClosePopovers?.();
      return;
    }

    if (opts.hasWordOpen()) {
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        ev.preventDefault();
        opts.onStepWord(ev.key === 'ArrowLeft' ? -1 : 1);
      }
      return;
    }

    if (opts.hasPassageOpen()) return;

    if (ev.key === 'f' || ev.key === 'F') {
      const curZ = camera.getState().zoom;
      if (Math.abs(curZ - camera.fitZoom) < 0.06) camera.resetOpening();
      else camera.fitAll();
    } else if (ev.key === '=' || ev.key === '+') {
      camera.zoomBy(1.28);
    } else if (ev.key === '-') {
      camera.zoomBy(1 / 1.28);
    } else if (ev.key === '0') {
      camera.resetOpening();
    }
  });
}
