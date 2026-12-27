import { useEffect, useRef } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor as TiptapEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import Highlight from '@tiptap/extension-highlight'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import {
  Bold,
  Heading2,
  Highlighter,
  Italic,
  List as ListIcon,
  ListChecks,
  ListOrdered,
  Quote,
  Redo2,
  Table2,
  Undo2,
} from 'lucide-react'

interface EditorProps {
  content: string
  placeholder?: string
  onChange: (html: string, text: string) => void
  onReady?: (editor: TiptapEditor) => void
}

export function Editor({ content, placeholder = 'Start writing…', onChange, onReady }: EditorProps) {
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  const readyRef = useRef(onReady)
  readyRef.current = onReady

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: { openOnClick: false },
      }),
      Placeholder.configure({ placeholder }),
      Highlight,
      TaskList,
      TaskItem.configure({ nested: true }),
      // Tables keep legacy Faith Note tables editable after migration.
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content,
    onUpdate: ({ editor: instance }) => changeRef.current(instance.getHTML(), instance.getText()),
  })

  useEffect(() => {
    if (editor && !editor.isDestroyed) readyRef.current?.(editor)
  }, [editor])

  const state = useEditorState({
    editor,
    selector: ({ editor: instance }) => {
      if (!instance) return null
      return {
        bold: instance.isActive('bold'),
        italic: instance.isActive('italic'),
        heading: instance.isActive('heading', { level: 2 }),
        bullet: instance.isActive('bulletList'),
        ordered: instance.isActive('orderedList'),
        task: instance.isActive('taskList'),
        quote: instance.isActive('blockquote'),
        highlight: instance.isActive('highlight'),
        table: instance.isActive('table'),
        canUndo: instance.can().undo(),
        canRedo: instance.can().redo(),
      }
    },
  })

  if (!editor) return <div className="editor" aria-busy="true" />

  return (
    <div className="editor">
      <div className="toolbar" role="toolbar" aria-label="Formatting">
        <button
          type="button"
          aria-label="Bold"
          aria-pressed={state?.bold ?? false}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold size={18} />
        </button>
        <button
          type="button"
          aria-label="Italic"
          aria-pressed={state?.italic ?? false}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic size={18} />
        </button>
        <button
          type="button"
          aria-label="Heading"
          aria-pressed={state?.heading ?? false}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 size={18} />
        </button>
        <span className="toolbar__sep" aria-hidden="true" />
        <button
          type="button"
          aria-label="Bulleted list"
          aria-pressed={state?.bullet ?? false}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <ListIcon size={18} />
        </button>
        <button
          type="button"
          aria-label="Numbered list"
          aria-pressed={state?.ordered ?? false}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered size={18} />
        </button>
        <button
          type="button"
          aria-label="Checklist"
          aria-pressed={state?.task ?? false}
          onClick={() => editor.chain().focus().toggleTaskList().run()}
        >
          <ListChecks size={18} />
        </button>
        <button
          type="button"
          aria-label="Quote"
          aria-pressed={state?.quote ?? false}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          <Quote size={18} />
        </button>
        <button
          type="button"
          aria-label="Highlight"
          aria-pressed={state?.highlight ?? false}
          onClick={() => editor.chain().focus().toggleHighlight().run()}
        >
          <Highlighter size={18} />
        </button>
        <button
          type="button"
          aria-label="Insert table"
          aria-pressed={state?.table ?? false}
          onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        >
          <Table2 size={18} />
        </button>
        <span className="toolbar__sep" aria-hidden="true" />
        <button
          type="button"
          aria-label="Undo"
          disabled={!state?.canUndo}
          onClick={() => editor.chain().focus().undo().run()}
        >
          <Undo2 size={18} />
        </button>
        <button
          type="button"
          aria-label="Redo"
          disabled={!state?.canRedo}
          onClick={() => editor.chain().focus().redo().run()}
        >
          <Redo2 size={18} />
        </button>
      </div>
      {state?.table ? (
        <div className="toolbar toolbar--sub" role="toolbar" aria-label="Table editing">
          <button type="button" onClick={() => editor.chain().focus().addRowAfter().run()}>
            + Row
          </button>
          <button type="button" onClick={() => editor.chain().focus().addColumnAfter().run()}>
            + Column
          </button>
          <button type="button" onClick={() => editor.chain().focus().deleteRow().run()}>
            − Row
          </button>
          <button type="button" onClick={() => editor.chain().focus().deleteColumn().run()}>
            − Column
          </button>
          <button type="button" onClick={() => editor.chain().focus().deleteTable().run()}>
            Delete table
          </button>
        </div>
      ) : null}
      <EditorContent editor={editor} />
    </div>
  )
}
