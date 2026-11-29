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

export function BranchNode({ data, selected }: NodeProps<RepoFlowNode>) {
  const labelLines = branchLabelLines(data.label);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draftLabel, setDraftLabel] = useState(data.label);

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
    >
      <NodeResizer
        isVisible={Boolean(data.canvasMode && selected)}
        minWidth={96}
        minHeight={42}
        color="#fbbf24"
      />
      <Handle type="source" position={Position.Top} id="source-top" className="repo-flow-handle" />
      <Handle type="source" position={Position.Right} id="source-right" className="repo-flow-handle" />
      <Handle type="source" position={Position.Bottom} id="source-bottom" className="repo-flow-handle" />
      <Handle type="source" position={Position.Left} id="source-left" className="repo-flow-handle" />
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
