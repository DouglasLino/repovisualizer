import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";
import type { RepoFlowNode } from "../types";

export function CommitNode({ data, selected }: NodeProps<RepoFlowNode>) {
  const size = Math.max(32, Math.min(data.width ?? 70, (data.height ?? 70) - 28));
  const inputRef = useRef<HTMLInputElement>(null);
  const [draftLabel, setDraftLabel] = useState(data.label);
  const [draftMessage, setDraftMessage] = useState(data.message ?? "");

  useEffect(() => {
    if (data.editing) {
      setDraftLabel(data.label);
      setDraftMessage(data.message ?? "");
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [data.editing]);

  return (
    <div
      className={`repo-flow-commit-wrap${selected ? " repo-flow-node-selected" : ""}${data.modified ? " repo-flow-node-modified" : ""}${data.connectionTarget ? " repo-flow-connection-target" : ""}`}
      style={{ width: data.width, height: data.height }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          data.onLabelChange?.(draftLabel);
          data.onMessageChange?.(draftMessage);
          data.onLabelEditEnd?.();
        }
      }}
    >
      <NodeResizer
        isVisible={Boolean(data.canvasMode && selected)}
        minWidth={60}
        minHeight={60}
        color="#fbbf24"
      />
      <div className="repo-flow-node repo-flow-commit" style={{ backgroundColor: data.color, width: size, height: size }}>
        <Handle type="target" position={Position.Top} id="target-top" className="repo-flow-handle" />
        <Handle type="target" position={Position.Left} id="target-left" className="repo-flow-handle" />
        <Handle type="target" position={Position.Right} id="target-right" className="repo-flow-handle" />
        <Handle type="target" position={Position.Bottom} id="target-bottom" className="repo-flow-handle" />
        <Handle type="source" position={Position.Top} id="source-top" className="repo-flow-handle" />
        <Handle type="source" position={Position.Left} id="source-left" className="repo-flow-handle" />
        <Handle type="source" position={Position.Right} id="source-right" className="repo-flow-handle" />
        <Handle type="source" position={Position.Bottom} id="source-bottom" className="repo-flow-handle" />
        {data.editing ? (
          <input
            ref={inputRef}
            className="repo-flow-label-input repo-flow-commit-input nodrag nopan"
            value={draftLabel}
            aria-label="Editar texto de commit"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => setDraftLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === "Escape") {
                event.currentTarget.blur();
              }
            }}
          />
        ) : data.label}
      </div>
      {data.editing ? (
        <input
          className="repo-flow-label-input repo-flow-commit-message-input nodrag nopan"
          value={draftMessage}
          aria-label="Editar mensaje de commit"
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setDraftMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") {
              event.currentTarget.blur();
            }
          }}
        />
      ) : <span className="repo-flow-commit-message">{data.message}</span>}
    </div>
  );
}
