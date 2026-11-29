import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";
import type { RepoFlowNode } from "../types";

function branchLabelLines(label: string): string[] {
  if (label.length <= 14) {
    return [label];
  }

  const separators = ["/", "-", "_", " "];
  const separator = separators.find((current) => label.includes(current));

  if (!separator) {
    return [label];
  }

  const separatorIndex = label.indexOf(separator);

  return [
    label.slice(0, separatorIndex + separator.length),
    label.slice(separatorIndex + separator.length)
  ].filter(Boolean);
}

function ConnectionHandle({
  id,
  position,
  visible,
}: {
  id: string;
  position: Position;
  visible: boolean;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <Handle
      type="source"
      position={position}
      id={id}
      className={`repo-flow-handle repo-flow-connection-handle connection-handle-${position}${visible ? " is-visible" : ""}${hovered ? " is-hovered" : ""}`}
      aria-label="Arrastrar para crear una conexión"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <span className="repo-flow-connection-icon" aria-hidden="true">
        <span className="repo-flow-connection-arrow" />
      </span>
    </Handle>
  );
}

export function BranchNode({ data, selected }: NodeProps<RepoFlowNode>) {
  const labelLines = branchLabelLines(data.label);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draftLabel, setDraftLabel] = useState(data.label);
  const [hovered, setHovered] = useState(false);
  const showConnectionControls = Boolean(hovered && data.canvasMode && !data.editing);

  useEffect(() => {
    if (data.editing) {
      setDraftLabel(data.label);
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [data.editing]);

  return (
    <div
      className={`repo-flow-node repo-flow-branch${selected ? " repo-flow-node-selected" : ""}${data.modified ? " repo-flow-node-modified" : ""}${data.connectionTarget ? " repo-flow-connection-target" : ""}`}
      style={{ backgroundColor: data.color, width: data.width, height: data.height }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <NodeResizer
        isVisible={Boolean(data.canvasMode && selected)}
        minWidth={96}
        minHeight={42}
        color="#fbbf24"
      />
      <ConnectionHandle id="source-top" position={Position.Top} visible={showConnectionControls} />
      <ConnectionHandle id="source-right" position={Position.Right} visible={showConnectionControls} />
      <ConnectionHandle id="source-bottom" position={Position.Bottom} visible={showConnectionControls} />
      <ConnectionHandle id="source-left" position={Position.Left} visible={showConnectionControls} />
      <Handle type="target" position={Position.Top} id="target-top" className="repo-flow-handle" />
      <Handle type="target" position={Position.Right} id="target-right" className="repo-flow-handle" />
      <Handle type="target" position={Position.Bottom} id="target-bottom" className="repo-flow-handle" />
      <Handle type="target" position={Position.Left} id="target-left" className="repo-flow-handle" />
      {data.editing ? (
        <input
          ref={inputRef}
          className="repo-flow-label-input nodrag nopan"
          value={draftLabel}
          aria-label="Editar nombre de rama"
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setDraftLabel(event.target.value)}
          onBlur={() => {
            data.onLabelChange?.(draftLabel);
            data.onLabelEditEnd?.();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") {
              event.currentTarget.blur();
            }
          }}
        />
      ) : (
        <span>
          {labelLines.map((line, index) => (
            <span className="repo-flow-branch-line" key={`${line}-${index}`}>
              {line}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}
