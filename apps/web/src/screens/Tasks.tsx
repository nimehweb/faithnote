import { useState, type FormEvent } from 'react'
import { Check, Clock, Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { EmptyState } from '../components/EmptyState'
import { useApp, useUI } from '../lib/store'
import { formatDate } from '../lib/dates'

export function Tasks() {
  const tasks = useApp((s) => s.tasks)
  const addTask = useApp((s) => s.addTask)
  const updateTask = useApp((s) => s.updateTask)
  const deleteTask = useApp((s) => s.deleteTask)
  const showToast = useUI((s) => s.showToast)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) return
    addTask(trimmed, due)
    setTitle('')
    setDue('')
  }

  const active = tasks.filter((t) => !t.done)
  const done = tasks.filter((t) => t.done)

  return (
    <div className="screen">
      <PageHeader title="Tasks" sub="Steps of obedience and study to come back to." />

      <form className="task-form" onSubmit={onSubmit}>
        <label className="search">
          <span className="sr-only">New task</span>
          <Plus size={18} aria-hidden="true" />
          <input
            className="input"
            placeholder="Add a task, e.g. Read Psalm 23 slowly"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="task-form__due">
          <span className="sr-only">Due date</span>
          <input
            className="input"
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            aria-label="Due date"
          />
        </label>
        <button type="submit" className="btn btn--primary" disabled={!title.trim()}>
          Add
        </button>
      </form>

      {tasks.length === 0 ? (
        <EmptyState
          icon={<Check size={24} aria-hidden="true" />}
          title="No tasks yet"
          text="Add a step you want to take — a passage to read, a person to call, a truth to memorise. Tasks from the old Faith Note app appear here automatically."
        />
      ) : (
        <>
          <TaskList
            title="To do"
            items={active}
            onToggle={(id, value) => updateTask(id, { done: value })}
            onDelete={(id, label) => {
              deleteTask(id)
              showToast(`Task deleted${label ? `: ${label}` : ''}`)
            }}
          />
          {done.length > 0 ? (
            <TaskList
              title="Done"
              items={done}
              onToggle={(id, value) => updateTask(id, { done: value })}
              onDelete={(id, label) => {
                deleteTask(id)
                showToast(`Task deleted${label ? `: ${label}` : ''}`)
              }}
            />
          ) : null}
        </>
      )}
    </div>
  )
}

function TaskList({
  title,
  items,
  onToggle,
  onDelete,
}: {
  title: string
  items: ReturnType<typeof useApp.getState>['tasks']
  onToggle: (id: string, value: boolean) => void
  onDelete: (id: string, label: string) => void
}) {
  if (items.length === 0) return null
  return (
    <section className="section">
      <h2 className="section-title">{title}</h2>
      <div className="list">
        {items.map((task) => (
          <div key={task.id} className="list-row task-row" data-done={task.done}>
            <button
              type="button"
              className="task-check"
              aria-label={task.done ? `Mark “${task.title}” as not done` : `Mark “${task.title}” as done`}
              aria-pressed={task.done}
              onClick={() => onToggle(task.id, !task.done)}
            >
              {task.done ? <Check size={16} aria-hidden="true" /> : null}
            </button>
            <span className="list-row__main">
              <span className="list-row__title">{task.title}</span>
              <span className="list-row__meta">
                {task.due ? `Due ${formatDate(task.due)}` : 'No due date'}
                {task.minutes ? (
                  <>
                    {' · '}
                    <Clock size={12} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {task.minutes} min
                  </>
                ) : null}
              </span>
            </span>
            <button
              type="button"
              className="btn btn--icon"
              aria-label={`Delete task ${task.title}`}
              onClick={() => onDelete(task.id, task.title)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
