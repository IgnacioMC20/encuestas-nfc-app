import { Select as BaseSelect } from "@base-ui/react/select";
import type { ComponentProps } from "react";

export const SelectRoot = BaseSelect.Root;
export const SelectPortal = BaseSelect.Portal;

export function SelectValue({ className = "", ...props }: ComponentProps<typeof BaseSelect.Value>) {
  return <BaseSelect.Value className={`ui-select-value ${className}`.trim()} {...props} />;
}

export function SelectList({ children, className = "", ...props }: ComponentProps<typeof BaseSelect.List>) {
  return (
    <BaseSelect.List className={`ui-select-list ${className}`.trim()} {...props}>
      <BaseSelect.Group>{children}</BaseSelect.Group>
    </BaseSelect.List>
  );
}

export function SelectTrigger({ children, className = "", ...props }: ComponentProps<typeof BaseSelect.Trigger>) {
  return (
    <BaseSelect.Trigger className={`ui-input ui-select-trigger ${className}`.trim()} {...props}>
      {children}
      <BaseSelect.Icon aria-hidden="true" className="ui-select-chevron">
        <svg fill="none" viewBox="0 0 16 16">
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
        </svg>
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
  );
}

export function SelectPositioner({ className = "", ...props }: ComponentProps<typeof BaseSelect.Positioner>) {
  return <BaseSelect.Positioner className={`ui-select-positioner ${className}`.trim()} {...props} />;
}

export function SelectPopup({ className = "", ...props }: ComponentProps<typeof BaseSelect.Popup>) {
  return <BaseSelect.Popup className={`ui-select-popup ${className}`.trim()} {...props} />;
}

export function SelectItem({ children, className = "", ...props }: ComponentProps<typeof BaseSelect.Item>) {
  return (
    <BaseSelect.Item className={`ui-select-item ${className}`.trim()} {...props}>
      <BaseSelect.ItemText className="ui-select-item-text">{children}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator aria-hidden="true" className="ui-select-item-indicator">
        <svg fill="none" viewBox="0 0 16 16">
          <path d="m3.5 8.5 3 3 6-7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
        </svg>
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}
