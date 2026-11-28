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
    return pr
