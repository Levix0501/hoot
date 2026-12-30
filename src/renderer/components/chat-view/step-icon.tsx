import {
  BotIcon,
  Brain03Icon,
  Clock01Icon,
  ComputerTerminal01Icon,
  Delete02Icon,
  Edit03Icon,
  FileTextIcon,
  Folder01Icon,
  Image01Icon,
  InternetIcon,
  ListTodoIcon,
  MessageCircleQuestionMarkIcon,
  SearchIcon,
  SparklesIcon,
  Wrench01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { isThought, type Step } from '../../lib/steps'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'

/** The icons of the tools, by the names their calls have; the wrench for the others. */
const TOOL_ICONS: Readonly<Record<string, IconSvgElement | undefined>> = {
  Bash: ComputerTerminal01Icon,
  PowerShell: ComputerTerminal01Icon,
  Shell: ComputerTerminal01Icon,
  Script: ComputerTerminal01Icon,
  Monitor: ComputerTerminal01Icon,
  Read: FileTextIcon,
  List: Folder01Icon,
  'External directory': Folder01Icon,
  Edit: Edit03Icon,
  MultiEdit: Edit03Icon,
  Write: Edit03Icon,
  NotebookEdit: Edit03Icon,
  Delete: Delete02Icon,
  Glob: SearchIcon,
  Find: SearchIcon,
  Grep: SearchIcon,
  Search: SearchIcon,
  WebSearch: SearchIcon,
  'Web search': SearchIcon,
  WebFetch: InternetIcon,
  Network: InternetIcon,
  'View image': Image01Icon,
  'Generate image': Image01Icon,
  Wait: Clock01Icon,
  Plan: ListTodoIcon,
  Agent: BotIcon,
  Task: BotIcon,
  Skill: SparklesIcon,
  TodoWrite: ListTodoIcon,
  TaskCreate: ListTodoIcon,
  TaskUpdate: ListTodoIcon,
  TaskGet: ListTodoIcon,
  TaskList: ListTodoIcon,
  ExitPlanMode: ListTodoIcon,
  AskUserQuestion: MessageCircleQuestionMarkIcon,
}

function iconOf(step: Step): IconSvgElement {
  return isThought(step) ? Brain03Icon : (TOOL_ICONS[step.name] ?? Wrench01Icon)
}

/** The icon of a step, with a `label` where nothing beside it tells the tool. */
export function StepIcon({
  step,
  label,
  className,
}: {
  step: Step
  label?: string
  className?: string
}) {
  return (
    <Icon icon={iconOf(step)} className={cn('size-3.5 shrink-0', className)} aria-label={label} />
  )
}

/** How many icons the line of a run of steps has at most. */
const MOST_ICONS = 3

/**
 * The icons of the last steps of a run, the last one's last, each by the first
 * step that has it: that stays the same as others with it come.
 */
export function iconSteps(steps: readonly Step[]): Step[] {
  const own = new Map<IconSvgElement, Step>()
  for (const step of steps.toReversed()) {
    const icon = iconOf(step)
    if (own.has(icon) || own.size < MOST_ICONS) own.set(icon, step)
  }
  return [...own.values()].toReversed()
}
