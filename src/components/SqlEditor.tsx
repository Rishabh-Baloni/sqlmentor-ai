'use client';

import { closeCompletion, completionStatus } from '@codemirror/autocomplete';
import { SQLite, sql } from '@codemirror/lang-sql';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { keymap, tooltips } from '@codemirror/view';
import { basicSetup, EditorView } from 'codemirror';
import { useEffect, useRef } from 'react';
import { isDark, onThemeChange } from './theme';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
  onSubmit?: () => void;
  /** table name -> column names, for autocomplete */
  schema: Record<string, string[]>;
}

export default function SqlEditor({ value, onChange, onRun, onSubmit, schema }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const handlers = useRef({ onChange, onRun, onSubmit });
  const language = useRef(new Compartment());
  const theme = useRef(new Compartment());
  const initialValue = useRef(value);

  useEffect(() => {
    handlers.current = { onChange, onRun, onSubmit };
  });

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initialValue.current,
        extensions: [
          Prec.highest(
            keymap.of([
              { key: 'Mod-Enter', run: () => (handlers.current.onRun(), true) },
              { key: 'Mod-Shift-Enter', run: () => (handlers.current.onSubmit?.(), true) },
            ]),
          ),
          // Tab is deliberately not captured, so keyboard users can leave the editor.
          basicSetup,
          language.current.of(sql({ dialect: SQLite })),
          theme.current.of(isDark() ? oneDark : []),
          EditorView.lineWrapping,
          // Suggestions must never cover the buttons above the editor.
          tooltips({
            tooltipSpace: (v) => ({
              top: v.dom.getBoundingClientRect().top,
              left: 0,
              right: document.documentElement.clientWidth,
              bottom: window.innerHeight,
            }),
          }),
          EditorView.contentAttributes.of({ 'aria-label': 'SQL query' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) handlers.current.onChange(update.state.doc.toString());
            // Completions are computed late and could otherwise open after focus has left the editor.
            if (!update.view.hasFocus && completionStatus(update.state) !== null) {
              setTimeout(() => {
                if (!update.view.hasFocus) closeCompletion(update.view);
              });
            }
          }),
        ],
      }),
    });
    view.current = editor;
    const retheme = () => editor.dispatch({ effects: theme.current.reconfigure(isDark() ? oneDark : []) });
    const stop = onThemeChange(retheme);
    return () => {
      stop();
      editor.destroy();
    };
  }, []);

  useEffect(() => {
    view.current?.dispatch({ effects: language.current.reconfigure(sql({ dialect: SQLite, schema })) });
  }, [schema]);

  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== value) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div ref={host} className="sql-editor min-h-48 border-b border-line" />;
}
