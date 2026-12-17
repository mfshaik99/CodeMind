import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { EditorView } from '@uiw/react-codemirror';

// Light Theme Editor: Crisp warm-ivory / white glass editor with teal/sky/amber syntax
const lightEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#fcfbf9',
      color: '#1c1f24',
      colorScheme: 'light',
    },
    '.cm-scroller': {
      backgroundColor: '#fcfbf9',
    },
    '.cm-content': {
      caretColor: '#0d9488',
      padding: '12px 0',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: '#0d9488',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'rgba(13, 148, 136, 0.16)',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(13, 148, 136, 0.045)',
    },
    '.cm-gutters': {
      backgroundColor: '#f6f4ef',
      color: '#8b919a',
      borderRight: '1px solid #e7e4dc',
      paddingRight: '6px',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#edeae2',
      color: '#1c1f24',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: '#edeae2',
      border: '1px solid #d6d2c8',
      color: '#475569',
    },
    '.cm-tooltip': {
      backgroundColor: '#ffffff',
      border: '1px solid #e2dfd7',
      color: '#1c1f24',
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: '#0d9488',
      color: '#ffffff',
    },
    '.cm-placeholder': {
      color: '#94a3b8',
    },
  },
  { dark: false },
);

const lightHighlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword], color: '#0f766e', fontWeight: '600' },
  { tag: [t.string, t.special(t.string)], color: '#b45309' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#6b7280', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.null], color: '#0284c7' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#0369a1', fontWeight: '500' },
  { tag: [t.definition(t.variableName), t.variableName, t.propertyName], color: '#1c1f24' },
  { tag: [t.className, t.typeName], color: '#0d9488', fontWeight: '600' },
  { tag: t.operator, color: '#475569' },
]);

// Dark Theme Editor: Authentic VS Code Default Dark+ (#1E1E1E)
const vsCodeDarkTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#1e1e1e',
      color: '#d4d4d4',
      colorScheme: 'dark',
    },
    '.cm-scroller': {
      backgroundColor: '#1e1e1e',
      scrollbarColor: '#424242 #1e1e1e',
    },
    '.cm-content': {
      caretColor: '#aeafad',
      padding: '12px 0',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: '#aeafad',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: '#264f78',
    },
    '.cm-activeLine': {
      backgroundColor: '#2a2d2e',
    },
    '.cm-selectionMatch': {
      backgroundColor: 'rgba(58, 61, 65, 0.7)',
    },
    '.cm-searchMatch': {
      backgroundColor: 'rgba(234, 92, 0, 0.35)',
      outline: '1px solid #ea5c00',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'rgba(81, 92, 106, 0.85)',
    },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'rgba(0, 100, 0, 0.1)',
      outline: '1px solid #888888',
    },
    '.cm-gutters': {
      backgroundColor: '#1e1e1e',
      color: '#858585',
      borderRight: '1px solid #3e3e42',
      paddingRight: '6px',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#2a2d2e',
      color: '#c6c6c6',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: '#2d2d30',
      border: '1px solid #3e3e42',
      color: '#cccccc',
    },
    '.cm-panels': {
      backgroundColor: '#252526',
      color: '#d4d4d4',
      borderTop: '1px solid #3e3e42',
    },
    '.cm-panels.cm-panels-top': {
      borderBottom: '1px solid #3e3e42',
      borderTop: 'none',
    },
    '.cm-tooltip': {
      backgroundColor: '#252526',
      border: '1px solid #454545',
      color: '#cccccc',
    },
    '.cm-tooltip .cm-tooltip-arrow:before': {
      borderTopColor: '#454545',
      borderBottomColor: '#454545',
    },
    '.cm-tooltip .cm-tooltip-arrow:after': {
      borderTopColor: '#252526',
      borderBottomColor: '#252526',
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: '#04395e',
      color: '#ffffff',
    },
    '.cm-placeholder': {
      color: '#6a6a6a',
    },
  },
  { dark: true },
);

const vsCodeDarkHighlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword], color: '#569cd6' },
  { tag: [t.string, t.special(t.string)], color: '#ce9178' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#6a9955', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.null], color: '#b5cea8' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#dcdcaa' },
  { tag: [t.definition(t.variableName), t.variableName, t.propertyName], color: '#9cdcfe' },
  { tag: [t.className, t.typeName], color: '#4ec9b0' },
  { tag: t.operator, color: '#d4d4d4' },
]);

export const LIGHT_EDITOR_EXTENSIONS = [
  lightEditorTheme,
  syntaxHighlighting(lightHighlightStyle),
];

export const DARK_EDITOR_EXTENSIONS = [
  vsCodeDarkTheme,
  syntaxHighlighting(vsCodeDarkHighlightStyle),
];
