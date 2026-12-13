import type { CanvasConnection, CanvasNode } from "../../store/canvasStore";

type Bounds = { left: number; top: number; right: number; bottom: number };
type Visible = {
  visibleNodes: CanvasNode[];
  visibleNodeById: Map<string, CanvasNode>;
  visibleConnections: CanvasConnection[];
};

function intersects(node: CanvasNode, bounds: Bounds) {
  return !(node.x + node.width < bounds.left || node.x > bounds.right ||
    node.y + node.height < bounds.top || node.y > bounds.bottom);
}

/** One cache per immutable board and focus selection. The extra margin is
 * only for the candidate list. It never mounts additional cards or links. */
export function createCanvasVisibility(
  nodes: CanvasNode[], connections: CanvasConnection[], focus: ReadonlySet<string> | null,
) {
  let region: Bounds | undefined;
  let candidates = nodes;
  let links = connections;
  let previous: Visible | undefined;
  return (bounds: Bounds): Visible => {
    if (!region || bounds.left < region.left || bounds.right > region.right ||
        bounds.top < region.top || bounds.bottom > region.bottom) {
      const margin = 960;
      region = {
        left: bounds.left - margin, right: bounds.right + margin,
        top: bounds.top - margin, bottom: bounds.bottom + margin,
      };
      const area = region;
      candidates = nodes.filter(node => (!focus || focus.has(node.id)) && intersects(node, area));
      const ids = new Set(candidates.map(node => node.id));
      links = connections.filter(link => ids.has(link.fromId) && ids.has(link.toId));
    }

    const visibleNodes = candidates.filter(node => intersects(node, bounds));
    const last = previous;
    if (last && visibleNodes.length === last.visibleNodes.length &&
        visibleNodes.every((node, index) => node === last.visibleNodes[index])) return last;
    const visibleNodeById = new Map(visibleNodes.map(node => [node.id, node]));
    const visibleConnections = links.filter(link =>
      visibleNodeById.has(link.fromId) && visibleNodeById.has(link.toId));
    previous = { visibleNodes, visibleNodeById, visibleConnections };
    return previous;
  };
}
