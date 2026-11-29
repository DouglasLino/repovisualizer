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
  ConnectionMode,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useUpdateNodeInternals,
  getBezierPath,
  type Connection,
  type ConnectionLineComponentProps,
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
  RepoNodeData,
} from "./types";
import { Button } from "primereact/button";
import { BranchSettingsPanel } from "./BranchSettingsPanel";
import {
  createDefaultBranchSettings,
  type BranchSettings
} from "./layout/branchSettings";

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
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
}

type NodePositionMap = Record<string, XYPosition>;
type NodeEditState = { label?: string; message?: string; width?: number; height?: number };
type FitBounds = { x: number; y: number; width: number; height: number };
type HistoryRenderSets = {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  fadingNodeIds: Set<string>;
  fadingEdgeIds: Set<string>;
};

const commitNodeWidth = 136;
const commitNodeHeight = 70;

function nodeHasChanges(node: RepoFlowNode, edit: NodeEditState | undefined): boolean {
  if (!edit) {
    return false;
  }

  const defaultWidth = node.type === "branch" ? branchNodeWidth : commitNodeWidth;
  const defaultHeight = node.type === "branch" ? branchNodeHeight : commitNodeHeight;

  return (
    (edit.label !== undefined && edit.label !== node.data.label)
    || (edit.message !== undefined && edit.message !== node.data.message)
    || (edit.width !== undefined && edit.width !== defaultWidth)
    || (edit.height !== undefined && edit.height !== defaultHeight)
  );
}

function TemporaryConnectionLine({
  fromX,
  fromY,
  toX,
  toY,
  fromPosition,
  toPosition,
  fromNode,
}: ConnectionLineComponentProps<RepoFlowNode>) {
  const [path] = getBezierPath({
    sourceX: fromX,
    sourceY: fromY,
    sourcePosition: fromPosition,
    targetX: toX,
    targetY: toY,
    targetPosition: toPosition,
  });
  const color = (fromNode.data as RepoNodeData).color ?? "#2563eb";
  const angle = Math.atan2(toY - fromY, toX - fromX) * 180 / Math.PI;

  return (
    <g className="repo-flow-connection-preview">
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polygon
        points="0,0 -11,-5.5 -8.5,0 -11,5.5"
        transform={`translate(${toX}, ${toY}) rotate(${angle})`}
        fill={color}
        stroke={color}
        strokeWidth={1}
      />
    </g>
  );
}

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
    left.data.message === right.data.message &&
    left.data.canvasMode === right.data.canvasMode &&
    left.data.modified === right.data.modified &&
    left.data.width === right.data.width &&
    left.data.height === right.data.height &&
    left.data.editing === right.data.editing &&
    left.data.connectionTarget === right.data.connectionTarget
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
    left.data?.sourcePoint?.x === right.data?.sourcePoint?.x &&
    left.data?.sourcePoint?.y === right.data?.sourcePoint?.y &&
    left.data?.targetPoint?.x === right.data?.targetPoint?.x &&
    left.data?.targetPoint?.y === right.data?.targetPoint?.y &&
    left.data?.taxiLaneIndex === right.data?.taxiLaneIndex &&
    left.data?.editableAnchors === right.data?.editableAnchors &&
    left.data?.canvasMode === right.data?.canvasMode &&
    left.data?.modified === right.data?.modified &&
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
  darkMode = false,
  onToggleDarkMode,
}: RepoFlowCanvasProps) {
  const reactFlow = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();
  const branchOverlayRef = useRef<HTMLDivElement | null>(null);
  const nodeClickTimeoutRef = useRef<number | null>(null);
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
  const [nodeEdits, setNodeEdits] = useState<Record<string, NodeEditState>>({});
  const [deletedEdgeIds, setDeletedEdgeIds] = useState<Set<string>>(() => new Set());
  const [canvasEdges, setCanvasEdges] = useState<RepoFlowEdge[]>([]);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [connectionTargetNodeId, setConnectionTargetNodeId] = useState<string | null>(null);
  const [nodePositions, setNodePositions] = useState<NodePositionMap>({});
  const [flowNodes, setFlowNodes] = useState<RepoFlowNode[]>([]);
  const [historyRenderSets, setHistoryRenderSets] =
    useState<HistoryRenderSets | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [branchOverlaySize, setBranchOverlaySize] = useState({
    width: 0,
    height: 0,
  });
  const [branchSettings, setBranchSettings] = useState<BranchSettings>(() => {
    try {
      const saved = localStorage.getItem("repovisualizer-branch-settings");

      if (saved) {
        const parsed = JSON.parse(saved) as Partial<BranchSettings>;
        const defaults = createDefaultBranchSettings();

        return {
          mainBranches: Array.isArray(parsed.mainBranches)
            ? parsed.mainBranches.filter(
                (item): item is string =>
                  typeof item === "string" && item.trim().length > 0,
              )
            : defaults.mainBranches,
          groupSeparators: Array.isArray(parsed.groupSeparators)
            ? parsed.groupSeparators.filter(
                (item): item is string =>
                  typeof item === "string" && item.length === 1,
              )
            : defaults.groupSeparators,
        };
      }
    } catch {
      // Si las preferencias guardadas no son válidas, usamos los valores predeterminados.
    }

    return createDefaultBranchSettings();
  });
  const [settingsPanelOpen, setSettingsPanelOpen] = useState(false);
    const [canvasMode, setCanvasMode] = useState(false);
  const commitsBeforeHistoryRef = useRef<string[]>([]);
  const shouldFitRef = useRef(false);
  const edgesRef = useRef<RepoFlowEdge[]>([]);
  const displayEdgesRef = useRef<RepoFlowEdge[]>([]);
  const branchDragRef = useRef<{
    branchNodeId: string;
    branch: string;
    lastPosition: XYPosition;
  } | null>(null);

  useEffect(() => {
    localStorage.setItem(
      "repovisualizer-branch-settings",
      JSON.stringify(branchSettings),
    );
  }, [branchSettings]);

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

  // Las ediciones de Canvas pertenecen únicamente al grafo cargado actualmente.
  // Al volver a graficar o cambiar de proveedor recibimos una nueva respuesta y
  // restauramos su estado original, sin reutilizar cambios locales por coincidencia de nombres.
  useEffect(() => {
    if (!graph) {
      return;
    }

    setNodeEdits({});
    setEdgeEdits({});
    setCanvasEdges([]);
    setDeletedEdgeIds(new Set());
    setNodePositions({});
    setSelectedEdgeId(null);
    setEditingNodeId(null);
    setConnectionTargetNodeId(null);
  }, [graph]);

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
  }, [allBranches]);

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
    const observer = new ResizeObserver(updateSize);
    updateSize();
    observer.observe(overlay);
    return () => observer.disconnect();
  }, [graph]);

  const branches = useMemo(
    () =>
      selectedBranches.length
        ? selectedBranches
        : initialVisibleBranches(allBranches),
    [allBranches, selectedBranches],
  );
  const historyEvents = useMemo(() => buildHistoryEvents(graph, branches), [branches, graph]);
  const historySets = useMemo(() => {
    if (!graph || !historyMode) {
      return null;
    }
    return visibleHistorySets(graph, historyEvents, historyStep, branches);
  }, [branches, graph, historyEvents, historyMode, historyStep]);

  useEffect(() => {
    if (!historyMode || !historySets) {
      setHistoryRenderSets(null);
      return;
    }

    setHistoryRenderSets((current) => {
      if (!current) {
        return {
          nodeIds: historySets.nodeIds,
          edgeIds: historySets.edgeIds,
          fadingNodeIds: new Set(),
          fadingEdgeIds: new Set(),
        };
      }

      const removedNodeIds = new Set(
        [...current.nodeIds].filter(
          (nodeId) => !historySets.nodeIds.has(nodeId),
        ),
      );
      const removedEdgeIds = new Set(
        [...current.edgeIds].filter(
          (edgeId) => !historySets.edgeIds.has(edgeId),
        ),
      );

      if (removedNodeIds.size === 0 && removedEdgeIds.size === 0) {
        return {
          nodeIds: historySets.nodeIds,
          edgeIds: historySets.edgeIds,
          fadingNodeIds: new Set(),
          fadingEdgeIds: new Set(),
        };
      }

      return {
        nodeIds: new Set([...historySets.nodeIds, ...removedNodeIds]),
        edgeIds: new Set([...historySets.edgeIds, ...removedEdgeIds]),
        fadingNodeIds: removedNodeIds,
        fadingEdgeIds: removedEdgeIds,
      };
    });

    const timeout = window.setTimeout(() => {
      setHistoryRenderSets({
        nodeIds: historySets.nodeIds,
        edgeIds: historySets.edgeIds,
        fadingNodeIds: new Set(),
        fadingEdgeIds: new Set(),
      });
    }, 260);

    return () => window.clearTimeout(timeout);
  }, [historyMode, historySets]);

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
      branchSettings,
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
    branchSettings,
    connectionStyle,
    expandedCommitBranches,
    graph,
    historyRenderSets,
    historyMode,
    orientation,
  ]);

  useEffect(() => {
    setFlowNodes((current) => reuseStableNodes(
      baseElements.nodes.map((node) => {
        const edit = nodeEdits[node.id];

        return {
          ...node,
          position: nodePositions[node.id] ?? node.position,
          style: edit?.width || edit?.height
            ? { width: edit.width, height: edit.height }
            : undefined,
          data: {
            ...node.data,
            label: edit?.label ?? node.data.label,
            message: edit?.message ?? node.data.message,
            width: edit?.width,
            height: edit?.height,
            canvasMode,
            modified: nodeHasChanges(node, edit),
            editing: editingNodeId === node.id,
            connectionTarget: connectionTargetNodeId === node.id,
            onLabelChange: (label: string) => {
              setNodeEdits((current) => ({
                ...current,
                [node.id]: { ...current[node.id], label },
              }));
            },
            onLabelEditEnd: () => setEditingNodeId(null),
            onMessageChange: (message: string) => {
              setNodeEdits((current) => ({
                ...current,
                [node.id]: { ...current[node.id], message },
              }));
            },
          },
        };
      }),
      current,
    ));
  }, [baseElements.nodes, canvasMode, connectionTargetNodeId, editingNodeId, nodeEdits, nodePositions]);

  const nodes = flowNodes;

  const edges = useMemo(
    () => {
      const nextEdges = [...baseElements.edges, ...canvasEdges]
        .filter((edge) => !deletedEdgeIds.has(edge.id))
        .map<RepoFlowEdge>((edge) => {
        const edit = edgeEdits[edge.id];
        const edgeData = edge.data as NonNullable<RepoFlowEdge["data"]>;
        const source = edit?.source ?? edge.source;
        const target = edit?.target ?? edge.target;
        const sourceHandle = edit?.sourceSide
          ? `source-${edit.sourceSide}`
          : edit?.sourceHandle ?? edge.sourceHandle;
        const targetHandle = edit?.targetSide
          ? `target-${edit.targetSide}`
          : edit?.targetHandle ?? edge.targetHandle;
        const modified = Boolean(
          (edit?.curveOffset ?? 0) !== 0
          || edit?.sourcePoint
          || edit?.targetPoint
          || source !== edge.source
          || target !== edge.target
          || sourceHandle !== edge.sourceHandle
          || targetHandle !== edge.targetHandle
          || edgeData.modified,
        );

        return {
          ...edge,
          zIndex: 10_000,
          source,
          target,
          sourceHandle,
          targetHandle,
          data: {
            graphType: edgeData.graphType, 
            branch: edgeData.branch,
            color: edgeData.color,
            connectionStyle: edgeData.connectionStyle,
            orientation: edgeData.orientation,
            taxiLaneIndex: edgeData.taxiLaneIndex,
            editableAnchors: canvasMode ? true : edgeData.editableAnchors,
            canvasMode,
            modified,
            exiting: edgeData.exiting,
            curveOffset: edit?.curveOffset ?? 0,
            sourcePoint: edit?.sourcePoint,
            targetPoint: edit?.targetPoint,
            onCurveChange: changeEdgeCurve,
            onAnchorChange: changeEdgeAnchor,
            onEndpointChange: changeEdgeEndpoint,
            onEndpointDrag: setConnectionTargetNodeId,
            onEndpointDrop: dropEdgeEndpoint,
          },
        };
      });
      const stableEdges = reuseStableEdges(nextEdges, edgesRef.current);
      edgesRef.current = stableEdges;
      return stableEdges;
    },
    [baseElements.edges, canvasEdges, canvasMode, deletedEdgeIds, edgeEdits],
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
  }, [branches, expandedCommitBranches, orientation]);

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
    if (side === "bottom") {
      return {
        x: centerX,
        y:
          node.position.y +
          (node.type === "commit" ? commitNodeSize : size.height),
      };
    }
    if (side === "left") {
      return { x: node.position.x, y: centerY };
    }
    return { x: node.position.x + size.width, y: centerY };
  }

  function contentBounds(): FitBounds | null {
    if (nodes.length === 0) {
      return null;
    }

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));

    function includePoint(point: XYPosition) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }

    nodes.forEach((node) => {
      const size = nodeSize(node);
      includePoint(node.position);
      includePoint({
        x: node.position.x + size.width,
        y: node.position.y + size.height,
      });
    });

    if (connectionStyle === "taxi") {
      edges.forEach((edge) => {
        const sourceNode = nodeMap.get(edge.source);
        const targetNode = nodeMap.get(edge.target);
        if (!sourceNode || !targetNode) {
          return;
        }

        const source = handlePoint(sourceNode, edge.sourceHandle);
        const target = handlePoint(targetNode, edge.targetHandle);
        includePoint(source);
        includePoint(target);

        if (
          handleSide(edge.sourceHandle) === "top" &&
          handleSide(edge.targetHandle) === "top"
        ) {
          const busY = taxiBusY(
            source.y,
            target.y,
            edge.data?.taxiLaneIndex ?? 0,
            edge.data?.curveOffset ?? 0,
          );
          includePoint({ x: source.x, y: busY });
          includePoint({ x: target.x, y: busY });
        }
      });
    }

    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }

  function fitGraphToContent() {
    const bounds = connectionStyle === "taxi" ? contentBounds() : null;
    if (bounds) {
      reactFlow.fitBounds(bounds, { duration: 650, padding: 0.14 });
      return;
    }

    reactFlow.fitView({ duration: 650, padding: 0.18 });
  }

  useEffect(() => {
    if (!historyMode) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        exitHistoryMode();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [historyMode]);

  function fitGraph() {
    fitGraphToContent();
  }

  function exportDiagram() {
    if (!graph) {
      return;
    }

    exportDiagramImage(graph, nodes, edges);
  }

  function changeZoom(direction: 1 | -1) {
    const currentZoom = reactFlow.getZoom();
    const nextZoom = Math.max(
      0.2,
      Math.min(4, currentZoom + direction * 0.1),
    );
    reactFlow.zoomTo(nextZoom, { duration: 220 });
  }

  function toggleHistoryMode() {
    if (!historyMode) {
      commitsBeforeHistoryRef.current = expandedCommitBranches;
      setExpandedCommitBranches(allBranches);
      setHistoryStep(historyEvents.length);
      setHistoryMode(true);
      shouldFitRef.current = true;
      return;
    }

    exitHistoryMode();
  }

  function exitHistoryMode() {
    setExpandedCommitBranches(commitsBeforeHistoryRef.current);
    setHistoryMode(false);
    shouldFitRef.current = true;
  }

  function toggleCanvasMode() {
    setCanvasMode((current) => !current);
  }

  function changeHistoryStep(direction: -1 | 1) {
    setHistoryStep((current) =>
      Math.max(0, Math.min(historyEvents.length, current + direction)),
    );
  }

  function changeBranchSelection(nextBranches: string[]) {
    const addedBranches = nextBranches.filter((branch) => !branches.includes(branch));
    setSelectedBranches(nextBranches);
    shouldFitRef.current = true;

    if (addedBranches.length > 0) {
      void onBranchesRequest?.(addedBranches);
    }
  }

  function changeOrientation() {
    setNodePositions({});
    setOrientation((current) =>
      current === "vertical" ? "horizontal" : "vertical",
    );
    shouldFitRef.current = true;
  }

  function changeConnectionStyle(style: ConnectionStyle) {
    setConnectionStyle(style);
    shouldFitRef.current = true;
  }

  function saveBranchSettings(nextSettings: BranchSettings) {
    setBranchSettings(nextSettings);
    setSettingsPanelOpen(false);
    setNodePositions({});
    shouldFitRef.current = true;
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

  function changeEdgeEndpoint(
    edgeId: string,
    role: "source" | "target",
    nodeId: string,
    side: EdgeAnchorSide,
  ) {
    const handleKey = role === "source" ? "sourceHandle" : "targetHandle";

    setEdgeEdits((current) => ({
      ...current,
      [edgeId]: {
        ...current[edgeId],
        [role]: nodeId,
        [handleKey]: `${role}-${side}`,
      },
    }));
  }

  function dropEdgeEndpoint(
    edgeId: string,
    role: "source" | "target",
    point: XYPosition,
    nodeId: string | null,
    side?: EdgeAnchorSide,
  ) {
    const handleKey = role === "source" ? "sourceHandle" : "targetHandle";
    const pointKey = role === "source" ? "sourcePoint" : "targetPoint";

    setEdgeEdits((current) => ({
      ...current,
      [edgeId]: nodeId && side
        ? {
            ...current[edgeId],
            [role]: nodeId,
            [handleKey]: `${role}-${side}`,
            [pointKey]: undefined,
          }
        : {
            ...current[edgeId],
            [pointKey]: { x: Math.round(point.x), y: Math.round(point.y) },
          },
    }));
  }

  function clearSelectedEdge() {
    setSelectedEdgeId(null);
  }

  function selectNode(_: React.MouseEvent, node: RepoFlowNode) {
    clearSelectedEdge();
    if (editingNodeId !== null || node.data.editing) {
      return;
    }
    const edit = nodeEdits[node.id];
    const selectedNode = {
      ...node.data.graphNode,
      label: edit?.label ?? node.data.graphNode.label,
      message: edit?.message ?? node.data.graphNode.message,
    };

    const showDetails = () => onNodeSelect?.(selectedNode);

    if (!canvasMode) {
      showDetails();
      return;
    }

    if (nodeClickTimeoutRef.current !== null) {
      window.clearTimeout(nodeClickTimeoutRef.current);
    }
    nodeClickTimeoutRef.current = window.setTimeout(() => {
      showDetails();
      nodeClickTimeoutRef.current = null;
    }, 300);
  }

  function editNodeLabel(_: React.MouseEvent, node: RepoFlowNode) {
    if (!canvasMode) {
      return;
    }
    if (nodeClickTimeoutRef.current !== null) {
      window.clearTimeout(nodeClickTimeoutRef.current);
      nodeClickTimeoutRef.current = null;
    }
    setEditingNodeId(node.id);
  }

  function reconnectCanvasEdge(oldEdge: RepoFlowEdge, connection: Connection) {
    if (!canvasMode) {
      return;
    }

    setEdgeEdits((current) => ({
      ...current,
      [oldEdge.id]: {
        ...current[oldEdge.id],
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
      },
    }));
  }

  function connectCanvasNodes(connection: Connection) {
    if (!canvasMode) {
      return;
    }

    const sourceNode = nodes.find((node) => node.id === connection.source);
    const id = `canvas-edge:${crypto.randomUUID()}`;
    setCanvasEdges((current) => [
      ...current,
      {
        id,
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
        type: "repo-edge",
        selectable: true,
        data: {
          graphType: "branch_assumed",
          branch: sourceNode?.data.branch ?? "",
          color: sourceNode?.data.color ?? "#2563eb",
          connectionStyle,
          orientation,
          curveOffset: 0,
          editableAnchors: true,
          modified: true,
          onCurveChange: changeEdgeCurve,
          onAnchorChange: changeEdgeAnchor,
        },
      },
    ]);
  }

  function deleteCanvasEdges(edgesToDelete: RepoFlowEdge[]) {
    if (!canvasMode) {
      return;
    }

    setDeletedEdgeIds((current) => {
      const next = new Set(current);
      edgesToDelete.forEach((edge) => next.add(edge.id));
      return next;
    });
    setSelectedEdgeId(null);
  }

  function changeNodePositions(changes: NodeChange[]) {
    if (canvasMode) {
      const dimensionChanges = changes.filter(
        (change) => change.type === "dimensions" && change.dimensions,
      );

      if (dimensionChanges.length > 0) {
        setNodeEdits((current) => {
          const next = { ...current };

          dimensionChanges.forEach((change) => {
            if (change.type !== "dimensions" || !change.dimensions) {
              return;
            }
            next[change.id] = {
              ...next[change.id],
              width: Math.round(change.dimensions.width),
              height: Math.round(change.dimensions.height),
            };
          });

          return next;
        });
      }
    }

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

  const focusedMode = historyMode || canvasMode;
  const focusedModeLabel = canvasMode ? "Salir del modo Canvas" : "Salir del historial Git";

  return (
    <>
      {focusedMode ? (
        <button
          type="button"
          className="history-backdrop"
          aria-label={focusedModeLabel}
          onClick={canvasMode ? toggleCanvasMode : exitHistoryMode}
        />
      ) : null}
      <section
        className={`graph-shell${focusedMode ? " graph-shell-focus" : ""}${historyMode ? " graph-shell-history" : ""}${canvasMode ? " graph-shell-canvas" : ""}${draggingNode ? " graph-shell-dragging" : ""}`}
        style={
          {
            "--branch-overlay-width": `${branchOverlaySize.width}px`,
            "--branch-overlay-height": `${branchOverlaySize.height}px`,
          } as CSSProperties
        }
      >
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

        <div className="graph-workspace repo-flow-workspace">
          <UtilityMenu
            horizontalLayout={orientation === "vertical"}
            commitsExpanded={allBranches.every((branch) =>
              expandedCommitBranches.includes(branch),
            )}
            historyMode={historyMode}
            connectionStyle={connectionStyle}
            darkMode={darkMode}
            canvasMode={canvasMode}
            onToggleDarkMode={onToggleDarkMode}
            onToggleCanvasMode={toggleCanvasMode}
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
            onOpenSettings={() => setSettingsPanelOpen(true)}
          />
          <ReactFlow
            nodes={nodes}
            edges={displayEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            minZoom={0.2}
            maxZoom={4}
            nodesDraggable
            selectionOnDrag={false}
            panOnDrag
            connectionMode={ConnectionMode.Loose}
            connectionLineComponent={TemporaryConnectionLine}
            multiSelectionKeyCode="Shift"
            edgesReconnectable={false}
            deleteKeyCode={canvasMode ? ["Backspace", "Delete"] : null}
            onlyRenderVisibleElements
            onNodesChange={changeNodePositions}
            onNodeDragStart={startNodeDrag}
            onNodeDragStop={persistCurrentNodePositions}
            onNodeDoubleClick={editNodeLabel}
            onConnect={connectCanvasNodes}
            onEdgesDelete={deleteCanvasEdges}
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
          <GraphLegend />
          <ZoomControls
            zoomPercent={Math.round(zoomLevel * 100)}
            canZoomIn={zoomLevel < 4}
            canZoomOut={zoomLevel > 0.2}
            onZoomIn={() => changeZoom(1)}
            onZoomOut={() => changeZoom(-1)}
            onFitGraph={fitGraph}
          />
        </div>
      </section>
      {settingsPanelOpen ? (
        <BranchSettingsPanel
          settings={branchSettings}
          onSave={saveBranchSettings}
          onClose={() => setSettingsPanelOpen(false)}
        />
      ) : null}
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
