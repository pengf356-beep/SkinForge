import { createElement, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type WatchStatus } from "../types";
import { createStudio } from "./model.mjs";
import { createView, bindKeys, afterPaint } from "./view.mjs";

const services = {
  api,
  demo: false,
  get storage() { return window.localStorage; },
  listen: (handler: (status: WatchStatus) => void) =>
    listen<WatchStatus>("lcu-status", event => handler(event.payload)),
  chooseDir: () => open({ directory: true, multiple: false, title: "选择游戏目录" })
};

export function App() {
  const [model] = useState(() => createStudio(services));
  const [view] = useState(() => createView(createElement));
  const state = useSyncExternalStore(model.subscribe, model.get);
  const previous = useRef<typeof state | undefined>(undefined);

  useEffect(() => {
    const unbind = bindKeys(model, document);
    void model.init();
    return () => { unbind(); model.close(); };
  }, [model]);

  useLayoutEffect(() => {
    afterPaint(state, document, previous.current);
    previous.current = state;
  }, [state]);
  return view(model, state);
}
