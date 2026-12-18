import type { createElement, ReactElement } from "react";
import type { Studio, Snapshot } from "./model.mjs";
export function createView(h: typeof createElement): (model: Studio, state: Snapshot) => ReactElement;
export function bindKeys(model: Studio, doc: Document): () => void;
export function afterPaint(state: Snapshot, doc: Document, previous?: Snapshot): void;
