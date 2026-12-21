
import { useState } from "react";
import { PickControl, UserPickerModal } from "./PickerModal";

export interface PickedUser {
  id: number;
  username: string;
}

export default function UserPicker({
  value,
  onChange,
  emptyLabel = "— без владельца",
}: {
  value: PickedUser | null;
  onChange: (u: PickedUser | null) => void;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PickControl
        display={value ? value.username : null}
        emptyLabel={emptyLabel}
        onOpen={() => setOpen(true)}
        onClear={value ? () => onChange(null) : undefined}
      />
      <UserPickerModal
        open={open}
        onClose={() => setOpen(false)}
        onPick={(u) => onChange({ id: u.id, username: u.username })}
      />
    </>
  );
}
