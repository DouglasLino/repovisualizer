import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useUpdateNodeInternals,
  type EdgeTypes,
  type NodeChange,
  type NodeTypes,
  type XYPosition,
} from "@xyflow/react";
import { BranchSelector } from "../BranchSelector";
import { HistoryControls } from "../HistoryControls";
import { UtilityMenu } from "../UtilityMenu";
import { ZoomControls } from "../ZoomControls";
import type { GraphNode, GraphResponse } from "../../types/graph";
import { RepoEdge } from "./edges/RepoEdge";
import { exportDiagramImage } from "./export/exportDiagram";
import { GraphLegend } from "./GraphLegend";
import { BranchNode } from "./nodes/BranchNode";
import { CommitNode } from "./nodes/CommitNode";
import { buildHistoryEvents, visibleHistorySets } from "./history/flowHistory";
import {
  branchNodeHeight,
  branchNodeWidth,
  buildFlowElements,
  colorForBranch,
  commitNodeSize,
  initialVisibleBranches,
} from "./layout/flowLayout";
import type {
  ConnectionStyle,
  EdgeAnchorSide,
  EdgeEditState,
  FlowOrientation,
  RepoFlowEdge,
  RepoFlowNode,
} from "./types";
import { Button } from "primereact/button";

const nodeTypes: NodeTypes = {
  branch: BranchNode,
  commit: CommitNode,
};

const edgeTypes: EdgeTypes = {
  "repo-edge": RepoEdge,
};

interface RepoFlowCanvasProps {
  graph: GraphResponse | null;
  onNodeSelect?: (node: GraphNode) => void;
  onBranchesRequest?: (branches: string[]) => Promise<void>;
  onRefresh?: (branches: string[]) => void;
  refreshing?: boolean;
}

type NodePositionMap = Record<string, XYPosition>;
type FitBounds = { x: number; y: number; width: number; height: number };
type HistoryRenderSets = {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  fadingNodeIds: Set<string>;
  fadingEdgeIds: Set<string>;
};

const commitNodeWidth = 136;
const commitNodeHeight = 70;

function samePosition(left: XYPosition, right: XYPosition): boolean {
  return left.x === right.x && left.y === right.y;
}

function sameFlowNode(left: RepoFlowNode, right: RepoFlowNode): boolean {
  return (
    left.id === right.id &&
    left.type === right.type &&
    left.className === right.className &&
    left.draggable === right.draggable &&
    samePosition(left.position, right.position) &&
    left.data.graphNode === right.data.graphNode &&
    left.data.label === right.data.label &&
    left.data.branch === right.data.branch &&
    left.data.color === right.data.color &&
    left.data.message === right.data.message
  );
}

function sameFlowEdge(left: RepoFlowEdge, right: RepoFlowEdge): boolean {
  return (
    left.id === right.id &&
    left.source === right.source &&
    left.target === right.target &&
    left.sourceHandle === right.sourceHandle &&
    left.targetHandle === right.targetHandle &&
    left.type === right.type &&
    left.animated === right.animated &&
    left.selectable === right.selectable &&
    left.selected === right.selected &&
    left.data?.graphType === right.data?.graphType &&
    left.data?.branch === right.data?.branch &&
    left.data?.color === right.data?.color &&
    left.data?.connectionStyle === right.data?.connectionStyle &&
    left.data?.orientation === right.data?.orientation &&
    left.data?.curveOffset === right.data?.curveOffset &&
    left.data?.taxiLaneIndex === right.data?.taxiLaneIndex &&
    left.data?.editableAnchors === right.data?.editableAnchors &&
    left.data?.exiting === right.data?.exiting
  );
}

function reuseStableNodes(nextNodes: RepoFlowNode[], previousNodes: RepoFlowNode[]): RepoFlowNode[] {
  const previousById = new Map(previousNodes.map((node) => [node.id, node]));
  let changed = nextNodes.length !== previousNodes.length;
  const stableNodes = nextNodes.map((node, index) => {
    const previous = previousById.get(node.id);
    if (!previous || !sameFlowNode(node, previous)) {
      changed = true;
      return node;
    }
    if (previousNodes[index]?.id !== node.id) {
      changed = true;
    }
  return previous;
  });

  return changed ? stableNodes : previousNodes;
}

function reuseStableEdges(nextEdges: RepoFlowEdge[], previousEdges: RepoFlowEdge[]): RepoFlowEdge[] {
  const previousById = new Map(previousEdges.map((edge) => [edge.id, edge]));
  let changed = nextEdges.length !== previousEdges.length;
  const stableEdges = nextEdges.map((edge, index) => {
    const previous = previousById.get(edge.id);
    if (!previous || !sameFlowEdge(edge, previous)) {
      changed = true;
      return edge;
    }
    if (previousEdges[index]?.id !== edge.id) {
      changed = true;
    }
    return previous;
  });

  return changed ? stableEdges : previousEdges;
}

function RepoFlowCanvasInner({
  graph,
  onNodeSelect,
  onBranchesRequest,
  onRefresh,
  refreshing = false,
}: RepoFlowCanvasProps) {
  const reactFlow = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();
  const branchOverlayRef = useRef<HTMLDivElement | null>(null);
  const [orientation, setOrientation] = useState<FlowOrientation>("vertical");
  const [connectionStyle, setConnectionStyle] =
    useState<ConnectionStyle>("curved");
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [expandedCommitBranches, setExpandedCommitBranches] = useState<
    string[]
  >([]);
  const [historyMode, setHistoryMode] = useState(false);
  const [historyStep, setHistoryStep] = useState(0);
  const [draggingNode, setDraggingNode] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [edgeEdits, setEdgeEdits] = useState<Record<string, EdgeEditState>>({});
  const [nodePositions, setNodePositions] = useState<NodePositionMap>({});
  const [flowNodes, setFlowNodes] = useState<RepoFlowNode[]>([]);
  const [historyRenderSets, setHistoryRenderSets] =
    useState<HistoryRenderSets | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [canvasMode, setCanvasMode] = useState(false);
  const [branchOverlaySize, setBranchOverlaySize] = useState({
    width: 0,
    height: 0,
  });
  const commitsBeforeHistoryRef = useRef<string[]>([]);
  const shouldFitRef = useRef(false);
  const edgesRef = useRef<RepoFlowEdge[]>([]);
  const displayEdgesRef = useRef<RepoFlowEdge[]>([]);
  const branchDragRef = useRef<{
    branchNodeId: string;
    branch: string;
    lastPosition: XYPosition;
  } | null>(null);

  const EMPTY_BRANCHES: string[] = [];

  const allBranches = useMemo(
    () =>
      graph?.nodes
        .filter((node) => node.type === "branch")
        .map((node) => node.branch ?? node.label) ?? EMPTY_BRANCHES,
    [graph],
  );
  const initializedRepositoryRef = useRef<string | null>(null);
  const graphShapeRef = useRef<string>("");

  useEffect(() => {
    if (!graph) {
      return;
    }

    const nextGraphShape = graph.nodes
      .filter((node) => node.type === "commit")
      .map((node) => `${node.id}:${node.commitIndex ?? ""}`)
      .sort()
      .join("|");

    if (graphShapeRef.current !== nextGraphShape) {
      graphShapeRef.current = nextGraphShape;
      setNodePositions({});
    }

    if (initializedRepositoryRef.current !== graph.repository) {
      setSelectedBranches(initialVisibleBranches(allBranches));
      setExpandedCommitBranches(allBranches);

      initializedRepositoryRef.current = graph.repository;
      shouldFitRef.current = true;
      return;
    }

    setSelectedBranches((current) => {
      const availableBranches = new Set(allBranches);
      const availableSelection = current.filter((branch) => availableBranches.has(branch));
      return availableSelection.length > 0
        ? availableSelection
        : initialVisibleBranches(allBranches);
    });

    setExpandedCommitBranches(allBranches);
  }, [allBranches, graph]);

  useEffect(() => {
    const overlay = branchOverlayRef.current;
    if (!overlay) {
      return;
    }

    const updateSize = () => {
      setBranchOverlaySize({
        width: overlay.offsetWidth,
        height: overlay.offsetHeight,
      });
    };
    const observer = new ResizeObserver(upd 
                                        const baseElements = useMemo(() => {
    if (!graph) {
      return { nodes: [], edges: [] };
    }
    return buildFlowElements({
      graph,
      visibleBranches: branches,
      expandedCommitBranches,
      orientation,
      connectionStyle,
      edgeEdits: {},
      onCurveChange: changeEdgeCurve,
      onAnchorChange: changeEdgeAnchor,
      visibleNodeIds: historyRenderSets?.nodeIds,
      visibleEdgeIds: historyRenderSets?.edgeIds,
      fadingNodeIds: historyRenderSets?.fadingNodeIds,
      fadingEdgeIds: historyRenderSets?.fadingEdgeIds,
      layoutNodeIds: historyMode ? null : undefined,
    });
  }, [
    branches,
    connectionStyle,
    expandedCommitBranches,
    graph,
    historyRenderSets,
    historyMode,
    orientation,
  ]);

  useEffect(() => {
    setFlowNodes((current) => reuseStableNodes(
      baseElements.nodes.map((node) => ({
        ...node,
        position: nodePositions[node.id] ?? node.position,
      })),
      current,
    ));
  }, [baseElements.nodes, nodePositions]);

  const nodes = flowNodes;

  const edges = useMemo(
    () => {
      const nextEdges = baseElements.edges.map<RepoFlowEdge>((edge) => {
        const edit = edgeEdits[edge.id];
        const edgeData = edge.data as NonNullable<RepoFlowEdge["data"]>;

        return {
          ...edge,
          sourceHandle: edit?.sourceSide
            ? `source-${edit.sourceSide}`
            : edge.sourceHandle,
          targetHandle: edit?.targetSide
            ? `target-${edit.targetSide}`
            : edge.targetHandle,
          data: {
            graphType: edgeData.graphType,
            branch: edgeData.branch,
            color: edgeData.color,
            connectionStyle: edgeData.connectionStyle,
            orientation: edgeData.orientation,
            taxiLaneIndex: edgeData.taxiLaneIndex,
           editableAnchors: canvasMode ? true : edgeData.editableAnchors,
            exiting: edgeData.exiting,
            curveOffset: edit?.curveOffset ?? 0,
            onCurveChange: changeEdgeCurve,
            onAnchorChange: changeEdgeAnchor,
          },
        };
      });
      const stableEdges = reuseStableEdges(nextEdges, edgesRef.current);
      edgesRef.current = stableEdges;
      return stableEdges;
    },
    [baseElements.edges, edgeEdits, canvasMode],
  );

  const displayEdges = useMemo(() => {
    const nextEdges = edges.map((edge) => ({
      ...edge,
      selected: edge.id === selectedEdgeId,
    }));
    const stableEdges = reuseStableEdges(nextEdges, displayEdgesRef.current);
    displayEdgesRef.current = stableEdges;
    return stableEdges;
  }, [edges, selectedEdgeId]);

  useEffect(() => {
    if (historyMode) {
      return;
    }
    shouldFitRef.current = true;
  }, [branches, expandedCommitBranches, orientation, canvasMode]);

  useEffect(() => {
    if (!shouldFitRef.current || nodes.length === 0) {
      return;
    }

    shouldFitRef.current = false;
    window.requestAnimationFrame(() => {
      fitGraphToContent();
    });
  }, [connectionStyle, edges, nodes, reactFlow]);

  function taxiBusY(
    sourceY: number,
    targetY: number,
    laneIndex = 0,
    curveOffset = 0,
  ): number {
    const laneHeight = 54 + laneIndex * 28;

    return Math.min(sourceY, targetY) - laneHeight + curveOffset;
  }

  function nodeSize(node: RepoFlowNode) {
    return node.type === "branch"
      ? { width: branchNodeWidth, height: branchNodeHeight }
      : { width: commitNodeWidth, height: commitNodeHeight };
  }

  function handleSide(handleId: string | null | undefined): EdgeAnchorSide {
    const parts = handleId?.split("-");
    return (parts?.[parts.length - 1] as EdgeAnchorSide | undefined) ?? "top";
  }

  function handlePoint(
    node: RepoFlowNode,
    handleId: string | null | undefined,
  ) {
    const side = handleSide(handleId);
    const size = nodeSize(node);
    const centerX = node.position.x + size.width / 2;
    const centerY =
      node.position.y +
      (node.type === "commit" ? commitNodeSize / 2 : size.height / 2);

    if (side === "top") {
      return { x: centerX, y: node.position.y };
    }
    const baseElements = useMemo(() => {
    if (!graph) {
      return { nodes: [], edges: [] };
    }
    return buildFlowElements({
      graph,
      visibleBranches: branches,
      expandedCommitBranches,
      orientation,
      connectionStyle,
      edgeEdits: {},
      onCurveChange: changeEdgeCurve,
      onAnchorChange: changeEdgeAnchor,
      visibleNodeIds: historyRenderSets?.nodeIds,
      visibleEdgeIds: historyRenderSets?.edgeIds,
      fadingNodeIds: historyRenderSets?.fadingNodeIds,
      fadingEdgeIds: historyRenderSets?.fadingEdgeIds,
      layoutNodeIds: historyMode ? null : undefined,
    });
  }, [
    branches,
    connectionStyle,
    expandedCommitBranches,
    graph,
    historyRenderSets,
    historyMode,
    orientation,
  ]);

  useEffect(() => {
    setFlowNodes((current) => reuseStableNodes(
      baseElements.nodes.map((node) => ({
        ...node,
        position: nodePositions[node.id] ?? node.position,
      })),
      current,
    ));
  }, [baseElements.nodes, nodePositions]);

  const nodes = flowNodes;

  const edges = useMemo(
    () => {
      const nextEdges = baseElements.edges.map<RepoFlowEdge>((edge) => {
        const edit = edgeEdits[edge.id];
        const edgeData = edge.data as NonNullable<RepoFlowEdge["data"]>;

        return {
          ...edge,
          sourceHandle: edit?.sourceSide
            ? `source-${edit.sourceSide}`
            : edge.sourceHandle,
          targetHandle: edit?.targetSide
            ? `target-${edit.targetSide}`
            : edge.targetHandle,
          data: {
            graphType: edgeData.graphType,
            branch: edgeData.branch,
            color: edgeData.color,
            connectionStyle: edgeData.connectionStyle,
            orientation: edgeData.orientation,
            taxiLaneIndex: edgeData.taxiLaneIndex,
            editableAnchors: edgeData.editableAnchors,
            exiting: edgeData.exiting,
            curveOffset: edit?.curveOffset ?? 0,
            onCurveChange: changeEdgeCurve,
            onAnchorChange: changeEdgeAnchor,
          },
        };
      });
      const stableEdges = reuseStableEdges(nextEdges, edgesRef.current);
      edgesRef.current = stableEdges;
      return stableEdges;
    },
    [baseElements.edges, edgeEdits],
  );

  const displayEdges = useMemo(() => {
    const nextEdges = edges.map((edge) => ({
      ...edge,
      selected: edge.id === selectedEdgeId,
    }));
    const stableEdges = reuseStableEdges(nextEdges, displayEdgesRef.current);
    displayEdgesRef.current = stableEdges;
    return stableEdges;
  }, [edges, selectedEdgeId]);

  useEffect(() => {
    if (historyMode) {
      return;
    }
    shouldFitRef.current = true;
  }, [branches, expandedCommitBranches, orientation, canvasMode]);

  useEffect(() => {
    if (!shouldFitRef.current || nodes.length === 0) {
      return;
    }

    shouldFitRef.current = false;
    window.requestAnimationFrame(() => {
      fitGraphToContent();
    });
  }, [connectionStyle, edges, nodes, reactFlow]);

  function taxiBusY(
    sourceY: number,
    targetY: number,
    laneIndex = 0,
    curveOffset = 0,
  ): number {
    const laneHeight = 54 + laneIndex * 28;

    return Math.min(sourceY, targetY) - laneHeight + curveOffset;
  }

  function nodeSize(node: RepoFlowNode) {
    return node.type === "branch"
      ? { width: branchNodeWidth, height: branchNodeHeight }
      : { width: commitNodeWidth, height: commitNodeHeight };
  }

  function handleSide(handleId: string | null | undefined): EdgeAnchorSide {
    const parts = handleId?.split("-");
    return (parts?.[parts.length - 1] as EdgeAnchorSide | undefined) ?? "top";
  }

  function handlePoint(
    node: RepoFlowNode,
    handleId: string | null | undefined,
  ) {
    const side = handleSide(handleId);
    const size = nodeSize(node);
    const centerX = node.position.x + size.width / 2;
    const centerY =
      node.position.y +
      (node.type === "commit" ? commitNodeSize / 2 : size.height / 2);

    if (side === "top") {
      return { x: centerX, y: node.position.y };
    }
    function changeEdgeCurve(edgeId: string, curveOffset: number) {
    const nextOffset = Math.round(curveOffset);

    setEdgeEdits((current) => {
      if (current[edgeId]?.curveOffset === nextOffset) {
        return current;
      }

      return {
        ...current,
        [edgeId]: {
          ...current[edgeId],
          curveOffset: nextOffset,
        },
      };
    });
  }

  function changeEdgeAnchor(
    edgeId: string,
    role: "source" | "target",
    side: EdgeAnchorSide,
  ) {
    const key = role === "source" ? "sourceSide" : "targetSide";

    setEdgeEdits((current) => {
      if (current[edgeId]?.[key] === side) {
        return current;
      }

      return {
        ...current,
        [edgeId]: {
          ...current[edgeId],
          [key]: side,
        },
      };
    });
  }

  function clearSelectedEdge() {
    setSelectedEdgeId(null);
  }

  function selectNode(_: React.MouseEvent, node: RepoFlowNode) {
    clearSelectedEdge();
    onNodeSelect?.(node.data.graphNode);
  }

  function changeNodePositions(changes: NodeChange[]) {
    setFlowNodes((current) => {
      let next = applyNodeChanges(changes, current) as RepoFlowNode[];

      for (const change of changes) {
        if (
          change.type !== "position" ||
          !change.position ||
          change.dragging !== true
        ) {
          continue;
        }

        const draggedNode = next.find((node) => node.id === change.id);
        if (!draggedNode || draggedNode.type !== "branch") {
          continue;
        }

        const dragState = branchDragRef.current;
        if (!dragState || dragState.branchNodeId !== draggedNode.id) {
          continue;
        }

        const delta = {
          x: change.position.x - dragState.lastPosition.x,
          y: change.position.y - dragState.lastPosition.y,
        };

        if (delta.x === 0 && delta.y === 0) {
          continue;
        }

        next = next.map((node) =>
          node.type === "commit" && node.data.branch === dragState.branch
            ? {
                ...node,
                position: {
                  x: node.position.x + delta.x,
                  y: node.position.y + delta.y,
                },
              }
            : node,
        );

        window.requestAnimationFrame(() => {
          next
            .filter((node) => node.id === draggedNode.id || node.data.branch === dragState.branch)
            .forEach((node) => updateNodeInternals(node.id));
        });

        branchDragRef.current = {
          ...dragState,
          lastPosition: change.position,
        };
      }

      return next;
    });
  }

  function startNodeDrag(_: React.MouseEvent, node: RepoFlowNode) {
    setDraggingNode(true);

    if (node.type !== "branch") {
      branchDragRef.current = null;
      return;
    }

    branchDragRef.current = {
      branchNodeId: node.id,
      branch: node.data.branch,
      lastPosition: node.position,
    };
  }

  function persistCurrentNodePositions() {
    setDraggingNode(false);
    branchDragRef.current = null;
    setNodePositions((current) => {
      const next = { ...current };
      let changed = false;

      for (const node of reactFlow.getNodes()) {
        const currentPosition = current[node.id];
        if (
          currentPosition?.x === node.position.x &&
          currentPosition.y === node.position.y
        ) {
          continue;
        }

        next[node.id] = node.position;
        changed = true;
      }

      return changed ? next : current;
    });
  }

  if (!graph) {
    return (
      <section className="graph-empty">
        <i className="pi pi-share-alt" />
        <h2>Ingresa un repositorio para graficar ramas y commits.</h2>
      </section>
    );
  }

  const canvasModeShellStyle: CSSProperties = canvasMode
    ? {
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        width: "100vw",
        height: "100vh",
        background: "var(--surface-ground, #ffffff)",
        display: "flex",
        flexDirection: "column",
      }
    : {};

return (
  <>
      {historyMode ? (
        <button
          type="button"
          className="history-backdrop"
          aria-label="Salir del historial Git"
          onClick={exitHistoryMode}
        />
      ) : null}
      <section
        className={`graph-shell${historyMode ? " graph-shell-history" : ""}${draggingNode ? " graph-shell-dragging" : ""}${canvasMode ? " graph-shell-canvas-mode" : ""}`}
        style={
          {
            "--branch-overlay-width": `${branchOverlaySize.width}px`,
            "--branch-overlay-height": `${branchOverlaySize.height}px`,
            ...canvasModeShellStyle,
          } as CSSProperties
        }
      >
        {!canvasMode && (
          <>
            <div className="graph-branch-overlay" ref={branchOverlayRef}>
              <div className="graph-branch-actions">
                <Button
                  type="button"
                  text
                  className="branch-trigger branch-refresh-trigger"
                  icon={`pi pi-refresh${refreshing ? " pi-spin" : ""}`}
                  onClick={() => onRefresh?.(branches)}
                  disabled={refreshing}
                >
                  {refreshing ? "Actualizando..." : "Actualizar"}
                </Button>

                <BranchSelector
                  branches={allBranches}
                  selectedBranches={branches}
                  branchColor={(branch) => colorForBranch(branch, allBranches, graph.provider)}
                  onSelectionChange={changeBranchSelection}
                />
              </div>
            </div>

            <div className="graph-toolbar">
              <div className="graph-summary">
                <strong>{graph.repository}</strong>
                <span>
                  {nodes.length} nodos · {edges.length} relaciones
                </span>
              </div>
            </div>
          </>
        )}

        <div
          className="graph-workspace repo-flow-workspace"
          style={canvasMode ? { flex: 1, height: "100%" } : undefined}
        >
          <div
            style={{
              position: "absolute",
              top: "14px",
              right: "14px",
              zIndex: 20,
              display: "flex",
              gap: "8px",
            }}
          >
            {canvasMode && (
              <Button
                type="button"
                size="small"
                severity="secondary"
                icon="pi pi-refresh"
                label="Reordenar"
                onClick={() => {
                  setNodePositions({});
                  shouldFitRef.current = true;
                }}
              />
            )}
            <Button
              type="button"
              size="small"
              severity={canvasMode ? "warning" : "info"}
              icon={canvasMode ? "pi pi-window-minimize" : "pi pi-expand"}
              label={canvasMode ? "Salir de Modo Canvas" : "Modo Canvas"}
              onClick={() => setCanvasMode((prev) => !prev)}
            />
          </div>

          <UtilityMenu
            horizontalLayout={orientation === "vertical"}
            commitsExpanded={allBranches.every((branch) =>
              expandedCommitBranches.includes(branch),
            )}
            historyMode={historyMode}
            connectionStyle={connectionStyle}
            onToggleLayout={changeOrientation}
            onToggleCommits={() =>
              setExpandedCommitBranches((current) =>
                allBranches.every((branch) => current.includes(branch))
                  ? []
                  : allBranches,
              )
            }
            onToggleHistory={toggleHistoryMode}
            onExportDiagram={exportDiagram}
            onConnectionStyleChange={changeConnectionStyle}
          />
          <ReactFlow
            nodes={nodes}
            edges={displayEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            minZoom={0.2}
            maxZoom={2.2}
            nodesDraggable
            selectionOnDrag={false}
            panOnDrag
            multiSelectionKeyCode="Shift"
            onlyRenderVisibleElements
            onNodesChange={changeNodePositions}
            onNodeDragStart={startNodeDrag}
            onNodeDragStop={persistCurrentNodePositions}
            onEdgeClick={(event, edge) => {
              event.stopPropagation();
              setSelectedEdgeId(edge.id);
            }}
            onNodeClick={selectNode}
            onPaneClick={clearSelectedEdge}
            onMove={(_, viewport) => setZoomLevel(viewport.zoom)}
            className="repo-flow-canvas"
          >
            <Background
              variant={BackgroundVariant.Lines}
              gap={28}
              color="rgba(15, 23, 42, 0.08)"
            />
          </ReactFlow>
          {historyMode ? (
            <HistoryControls
              canGoPrevious={historyStep > 0}
              canGoNext={historyStep < historyEvents.length}
              onPrevious={() => changeHistoryStep(-1)}
              onNext={() => changeHistoryStep(1)}
            />
          ) : null}
          {!canvasMode && <GraphLegend />}
          <ZoomControls
            zoomPercent={Math.round(zoomLevel * 100)}
            canZoomIn={zoomLevel < 2.2}
            canZoomOut={zoomLevel > 0.2}
            onZoomIn={() => changeZoom(1)}
            onZoomOut={() => changeZoom(-1)}
            onFitGraph={fitGraph}
          />
        </div>
      </section>
    </>
  );
}

export function RepoFlowCanvas(props: RepoFlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <RepoFlowCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
          
                                        
  
