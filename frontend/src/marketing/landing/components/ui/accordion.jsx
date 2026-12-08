import { Content, Header, Item, Root, Trigger } from "@radix-ui/react-accordion";
import { ChevronDown } from "lucide-react";
import { forwardRef } from "react";
import { cn } from "@/lib/utils";
const Accordion = Root;
const AccordionItem = /*#__PURE__*/forwardRef(({
  className,
  ...props
}, ref) => /*#__PURE__*/<Item ref={ref} className={cn("border-b", className)} {...props} />);
AccordionItem.displayName = "AccordionItem";
const AccordionTrigger = /*#__PURE__*/forwardRef(({
  className,
  children,
  ...props
}, ref) => /*#__PURE__*/<Header className="flex">{/*#__PURE__*/<Trigger ref={ref} className={cn("flex flex-1 items-center justify-between py-4 text-sm font-medium transition-all hover:underline text-left [&[data-state=open]>svg]:rotate-180", className)} {...props}>{children}{/*#__PURE__*/<ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200" />}</Trigger>}</Header>);
AccordionTrigger.displayName = Trigger.displayName;
const AccordionContent = /*#__PURE__*/forwardRef(({
  className,
  children,
  ...props
}, ref) => /*#__PURE__*/<Content ref={ref} className="overflow-hidden text-sm data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down" {...props}>{/*#__PURE__*/<div className={cn("pb-4 pt-0", className)}>{children}</div>}</Content>);
AccordionContent.displayName = Content.displayName;
export { Accordion };
export { AccordionContent };
export { AccordionItem };
export { AccordionTrigger };
