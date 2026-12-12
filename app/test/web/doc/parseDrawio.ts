// 試験の補助：展開済みの XML（`<mxGraphModel>` か、圧縮されていない `<mxfile>`）から、モデルを作る。本番は `drawioRender.ts` が、圧縮の展開（`inflateDiagram`）を挟んで、同じ部品を組む。
import { buildModel, DrawioError, type DxModel, pageOf } from '../../../src/web/doc/render/drawioModel';

export function parseDrawio(xml: string): DxModel {
  const page = pageOf(xml);
  if (!page.model) throw new DrawioError('圧縮された図は、先に展開してください');
  return buildModel(page.model, page.pages);
}
