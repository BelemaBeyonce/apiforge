import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api.js";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import "monaco-editor/languages/definitions/python/register.js";
import "monaco-editor/languages/definitions/javascript/register.js";
import "monaco-editor/languages/definitions/sql/register.js";
self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });
export default function CodeEditor({
  value,
  onChange,
  language,
  theme,
  fontSize,
}: {
  value: string;
  onChange: (value: string) => void;
  language: string;
  theme: string;
  fontSize: number;
}) {
  return (
    <Editor
      height="100%"
      language={language}
      value={value}
      onChange={(value) => onChange(value || "")}
      theme={theme === "dark" ? "vs-dark" : "light"}
      options={{
        fontFamily: "JetBrains Mono, monospace",
        fontSize,
        minimap: { enabled: false },
        padding: { top: 20 },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 4,
        accessibilitySupport: "on",
        // Prefer the established textarea input path for assistive technology
        // and consistent browser automation over the emerging EditContext API.
        editContext: false,
        ariaLabel: "Assessment response editor",
        wordWrap: "on",
      }}
    />
  );
}
