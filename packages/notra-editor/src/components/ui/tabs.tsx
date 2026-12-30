import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

function Tabs({ className, orientation = "horizontal", ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn("nt:group/tabs nt:flex nt:gap-2 nt:data-horizontal:flex-col", className)}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "nt:group/tabs-list nt:inline-flex nt:w-fit nt:items-center nt:justify-center nt:rounded-lg nt:p-[3px] nt:text-muted-foreground nt:group-data-horizontal/tabs:h-8 nt:group-data-vertical/tabs:h-fit nt:group-data-vertical/tabs:flex-col nt:data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "nt:bg-muted",
        line: "nt:gap-1 nt:bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
)

function TabsList({
  className,
  variant = "default",
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "nt:relative nt:inline-flex nt:h-[calc(100%-1px)] nt:flex-1 nt:items-center nt:justify-center nt:gap-1.5 nt:rounded-md nt:border nt:border-transparent nt:px-1.5 nt:py-0.5 nt:text-sm nt:font-medium nt:whitespace-nowrap nt:text-foreground/60 nt:transition-all nt:group-data-vertical/tabs:w-full nt:group-data-vertical/tabs:justify-start nt:hover:text-foreground nt:focus-visible:border-ring nt:focus-visible:ring-[3px] nt:focus-visible:ring-ring/50 nt:focus-visible:outline-1 nt:focus-visible:outline-ring nt:disabled:pointer-events-none nt:disabled:opacity-50 nt:has-data-[icon=inline-end]:pr-1 nt:has-data-[icon=inline-start]:pl-1 nt:aria-disabled:pointer-events-none nt:aria-disabled:opacity-50 nt:dark:text-muted-foreground nt:dark:hover:text-foreground nt:group-data-[variant=default]/tabs-list:data-active:shadow-sm nt:group-data-[variant=line]/tabs-list:data-active:shadow-none nt:[&_svg]:pointer-events-none nt:[&_svg]:shrink-0 nt:[&_svg:not([class*=size-])]:size-4",
        "nt:group-data-[variant=line]/tabs-list:bg-transparent nt:group-data-[variant=line]/tabs-list:data-active:bg-transparent nt:dark:group-data-[variant=line]/tabs-list:data-active:border-transparent nt:dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        "nt:data-active:bg-background nt:data-active:text-foreground nt:dark:data-active:border-input nt:dark:data-active:bg-input/30 nt:dark:data-active:text-foreground",
        "nt:after:absolute nt:after:bg-foreground nt:after:opacity-0 nt:after:transition-opacity nt:group-data-horizontal/tabs:after:inset-x-0 nt:group-data-horizontal/tabs:after:bottom-[-5px] nt:group-data-horizontal/tabs:after:h-0.5 nt:group-data-vertical/tabs:after:inset-y-0 nt:group-data-vertical/tabs:after:-right-1 nt:group-data-vertical/tabs:after:w-0.5 nt:group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("nt:flex-1 nt:text-sm nt:outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants }
