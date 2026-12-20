import { ListVideoIcon } from 'lucide-react'
import { AUTO_START_LIMITS, AUTO_START_OFF } from '../../../shared/auto-start'
import { useWorkQueue } from '../../store/work-queue-store'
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
                  className="shrink-0 [app-region:no-drag]"
                  aria-label="Auto-start"
                  data-testid="auto-start"
                  data-limit={limit}
                />
              }
            />
          }
        >
          <ListVideoIcon data-icon={on ? 'inline-start' : undefined} />
          {on && <span className="tabular-nums">{limit}</span>}
        </TooltipTrigger>
        <TooltipContent side="bottom">Auto-start</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-auto min-w-36 [app-region:no-drag]">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Auto-start</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={limit}
            onValueChange={(value: unknown) => setAutoStart(Number(value))}
          >
            <DropdownMenuRadioItem
              closeOnClick
              value={AUTO_START_OFF}
              data-testid={`auto-start-${AUTO_START_OFF}`}
            >
              Off
            </DropdownMenuRadioItem>
            {AUTO_START_LIMITS.map((count) => (
              <DropdownMenuRadioItem
                key={count}
                closeOnClick
                value={count}
                data-testid={`auto-start-${count}`}
              >
                {`${count} at a time`}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
