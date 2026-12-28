import { ListVideoIcon } from '@hugeicons/core-free-icons'
import { AUTO_START_LIMITS, AUTO_START_OFF } from '../../../shared/auto-start'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useWorkQueue } from '../../store/work-queue-store'
import { Icon } from '../icon'
import { BUTTON_CLASS } from '../navigation-button'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

/**
 * What sets how many issues the queue starts by itself to have under way at
 * once (see `startAutoStart`), off or a number: an icon while it starts none,
 * with the number while it does.
 */
export function AutoStartMenu() {
  const t = useMessages()
  const limit = useWorkQueue((state) => state.autoStart)
  const setAutoStart = useWorkQueue((state) => state.setAutoStart)
  const on = limit !== AUTO_START_OFF
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size={on ? 'sm' : 'icon-sm'}
                  className={cn('shrink-0', BUTTON_CLASS)}
                  aria-label={t.tasks.autoStart}
                  data-testid="auto-start"
                  data-limit={limit}
                />
              }
            />
          }
        >
          <Icon icon={ListVideoIcon} data-icon={on ? 'inline-start' : undefined} />
          {on && <span className="tabular-nums">{limit}</span>}
        </TooltipTrigger>
        <TooltipContent side="bottom">{t.tasks.autoStart}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-auto min-w-36 [app-region:no-drag]">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t.tasks.autoStart}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={limit}
            onValueChange={(value: unknown) => setAutoStart(Number(value))}
          >
            <DropdownMenuRadioItem
              closeOnClick
              value={AUTO_START_OFF}
              data-testid={`auto-start-${AUTO_START_OFF}`}
            >
              {t.tasks.autoStartOff}
            </DropdownMenuRadioItem>
            {AUTO_START_LIMITS.map((count) => (
              <DropdownMenuRadioItem
                key={count}
                closeOnClick
                value={count}
                data-testid={`auto-start-${count}`}
              >
                {t.tasks.atATime(count)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
