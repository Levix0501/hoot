import { cn } from 'cn'
import type { ReactNode } from 'react'
import owl from '../../assets/hoot-owl.png'
import { projectHue } from '../../lib/project-badge'
import { ProjectBadge } from '../project-badge'
import { ProviderMarkIcon } from '../provider-icon'
import { TextLink } from './text-link'

/** A source of skills that the user can add from without its address. */
export interface SkillSource {
  /** Its repository on GitHub. */
  source: string
  /** Who makes it. */
  name: string
  /** Their mark, in one color; two letters of their name where Hoot has none. */
  mark?: ReactNode
}

/** Those who make agents, or tools that agents work with, and publish skills for them. */
export const SKILL_SOURCES: readonly SkillSource[] = [
  {
    source: 'anthropics/skills',
    name: 'Anthropic',
    mark: <ProviderMarkIcon mark="anthropic" />,
  },
  { source: 'openai/skills', name: 'OpenAI', mark: <ProviderMarkIcon mark="openai" /> },
  {
    source: 'vercel-labs/agent-skills',
    name: 'Vercel',
    mark: (
      <svg viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 3 23 21H1Z" />
      </svg>
    ),
  },
  { source: 'expo/skills', name: 'Expo' },
  { source: 'cloudflare/skills', name: 'Cloudflare' },
  { source: 'huggingface/skills', name: 'Hugging Face' },
  { source: 'supabase/agent-skills', name: 'Supabase' },
]

export function SourceMark({ name, mark }: SkillSource) {
  if (mark === undefined) {
    return (
      <ProjectBadge
        name={name}
        hue={projectHue(name)}
        className="size-5 rounded-[28%] text-[9px]"
      />
    )
  }
  return (
    <span
      aria-hidden
      className="grid size-5 shrink-0 place-items-center rounded-[28%] bg-foreground/[0.07] text-foreground [&>svg]:size-3"
    >
      {mark}
    </span>
  )
}

/** A source by its name, with a link to its page where it has one. */
export function SourceName({
  source,
  page,
  testId,
}: {
  source: string
  page: string | null
  testId: string
}) {
  const name = <span className="truncate">{source}</span>
  return (
    <span className="flex min-w-0 text-muted-foreground" data-testid={testId}>
      {page === null ? (
        name
      ) : (
        <TextLink href={page} testId={`${testId}-link`}>
          {name}
        </TextLink>
      )}
    </span>
  )
}

/** Hoot's own mark, beside those of the sources: the owl on white, as its icon has it. */
export function HootMark({ className }: { className?: string }) {
  return (
    <img
      src={owl}
      alt=""
      draggable={false}
      className={cn('shrink-0 rounded-[28%] bg-white ring-1 ring-foreground/10', className)}
    />
  )
}
