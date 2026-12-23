import { activeStage } from '../../src/body/engine';

export interface StageMetrics {
  frames: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  detail: string;
  pixelRatio: number;
  graphics: string;
}

declare global {
  interface Window {
    readStage: () => StageMetrics | null;
    loseStage: () => () => void;
  }
}

export function exposeMetrics(): void {
  window.readStage = () => {
    const stage = activeStage();
    if (!stage) return null;
    const { renderer, quality } = stage;
    const context = renderer.getContext();
    const extension = context.getExtension('WEBGL_debug_renderer_info');
    return {
      frames: renderer.info.render.frame,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      detail: quality.detail,
      pixelRatio: renderer.getPixelRatio(),
      graphics: extension ? String(context.getParameter(extension.UNMASKED_RENDERER_WEBGL)) : '',
    };
  };
  window.loseStage = () => {
    const extension = activeStage()?.renderer.getContext().getExtension('WEBGL_lose_context');
    extension?.loseContext();
    return () => extension?.restoreContext();
  };
}
