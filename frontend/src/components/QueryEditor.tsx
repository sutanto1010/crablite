import { Component, onMount, onCleanup, createEffect } from "solid-js";
import { EditorState, Compartment } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, placeholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { autocompletion } from "@codemirror/autocomplete";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { sql, SQLite } from "@codemirror/lang-sql";
import { oneDark } from "@codemirror/theme-one-dark";
import { theme, isRedis, tables } from "../lib/store";

interface QueryEditorProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (value: string) => void;
  onRun: () => void;
  onSave: () => void;
}

const QueryEditor: Component<QueryEditorProps> = (props) => {
  let container!: HTMLDivElement;
  onMount(() => {
    const redis = isRedis();
    const colors = new Compartment();
    const language = new Compartment();
    const state = EditorState.create({
      doc: props.value,
      extensions: [
        lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), history(),
        keymap.of([
          { key: "Mod-Enter", run: () => (props.onRun(), true) },
          { key: "Ctrl-Enter", run: () => (props.onRun(), true) },
          { key: "Mod-s", run: () => (props.onSave(), true) },
          ...defaultKeymap, ...historyKeymap,
        ]),
        placeholder(redis ? "Enter one Redis command, e.g. PING" : "Write SQL or open a table from Connections"),
        language.of([]), colors.of([]), EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": redis ? "Redis command" : "SQL editor" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) props.onChange(update.state.doc.toString());
          if (update.selectionSet || update.docChanged) {
            const { from, to } = update.state.selection.main;
            props.onSelect(update.state.sliceDoc(from, to));
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: container });
    createEffect(() => {
      view.dispatch({ effects: colors.reconfigure(theme() === "dark" ? oneDark : syntaxHighlighting(defaultHighlightStyle)) });
    });
    createEffect(() => {
      if (redis) return;
      const schema = Object.fromEntries(tables().map(name => [name, []]));
      view.dispatch({ effects: language.reconfigure([sql({ dialect: SQLite, upperCaseKeywords: true, schema }), autocompletion()]) });
    });
    createEffect(() => {
      const current = view.state.doc.toString();
      if (current !== props.value) view.dispatch({ changes: { from: 0, to: current.length, insert: props.value } });
    });
    onCleanup(() => {
      props.onSelect("");
      view.destroy();
    });
  });
  return <div class="editor-shell" ref={container} />;
};

export default QueryEditor;
