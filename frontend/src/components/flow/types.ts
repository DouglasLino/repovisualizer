import type { Edge, Node } from "@xyflow/react";
import type { GraphEdgeType, GraphNode } from "../../types/graph";

export type FlowOrientation = "vertical" | "horizontal";
export type ConnectionStyle = "curved" | "straight" | "taxi";
export type EdgeAnchorSide = "top" | "right" | "bottom" | "left";

export interface EdgeEditState {
  source?: string;
  target?: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  sourceSide?: EdgeAnchorSide;
  targetSide?: EdgeAnchorSide;
  curveOffset?: number;
  sourcePoint?: { x: number; y: number };
  targetPoint?: { x: number; y: number };
}

export interface RepoNodeData extends Record<string, unknown> {
  graphNode: GraphNode;
  label: string;
  branch: string;
  color: string;
  message?: string | null;
  canvasMode?: boolean;
  modified?: boolean;
  width?: number;
  height?: number;
  editing?: boolean;
  onLabelChange?: (label: string) => void;
  onMessageChange?: (message: string) => void;
  onLabelEditEnd?: () => void;
  connectionTarget?: boolean;
}

export interface RepoEdgeData extends Record<string, unknown> {
  graphType: GraphEdgeType;
  branch: string;
  color: string;
  connectionStyle: ConnectionStyle;
  orientation: FlowOrientation;
  curveOffset: number;
  taxiLaneIndex?: number;
  editableAnchors: boolean;
  canvasMode?: boolean;
  modified?: boolean;
  exiting?: boolean;
  onCurveChange?: (edgeId: string, curveOffset: number) => void;
  onAnchorChange?: (edgeId: string, role: "source" | "target", side: EdgeAnchorSide) => void;
  onEndpointChange?: (
    edgeId: string,
    role: "source" | "target",
    nodeId: string,
    side: EdgeAnchorSide,
  ) => void;
  onEndpointDrag?: (nodeId: string | null) => void;
  onEndpointDrop?: (
    edgeId: string,
    role: "source" | "target",
    point: { x: number; y: number },
    nodeId: string | null,
    side?: EdgeAnchorSide,
  ) => void;
  sourcePoint?: { x: number; y: number };
  targetPoint?: { x: number; y: number };
}

export type RepoFlowNode = Node<RepoNodeData, "branch" | "commit">;
export type RepoFlowEdge = Edge<RepoEdgeData, "repo-edge">;
