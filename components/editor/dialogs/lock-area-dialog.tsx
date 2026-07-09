"use client";

import { useState } from "react";
import { Button, Checkbox, Dialog, Input } from "@/components/ds";
import { hashAreaPassword, verifyAreaPassword } from "@/lib/worksheet/area-lock";
import { findAreaOf } from "@/lib/worksheet/flatten";
import { useEditor } from "../state/editor-provider";
import { Field } from "./parts";

/**
 * Lock / unlock an area (Mathcad "Protect area", Func §6.8). One dialog, two
 * modes decided by the target area's current state. The password is optional —
 * an unpassworded lock still freezes the subtree against edits; a password adds
 * a gate on unlocking. Soft protection by design (see area-lock.ts): it stops
 * accidental edits, not a collaborator reading the JSON.
 */
export function LockAreaDialog({
  regionId,
  onClose,
}: {
  regionId: string | null;
  onClose: () => void;
}) {
  const { state, dispatch } = useEditor();
  const area = regionId ? findAreaOf(state.content, regionId) : null;

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [hideContents, setHideContents] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!area) return null;
  const locked = area.locked === true;

  const lock = async () => {
    if (password !== confirm) {
      setError("The passwords don't match. Retype them, or clear both to lock without one.");
      return;
    }
    setBusy(true);
    const passwordHash = password ? await hashAreaPassword(password) : undefined;
    dispatch({ type: "LOCK_AREA", id: area.id, passwordHash, hideContents });
    onClose();
  };

  const unlock = async () => {
    if (area.passwordHash) {
      setBusy(true);
      const ok = await verifyAreaPassword(password, area.passwordHash);
      setBusy(false);
      if (!ok) {
        setError("That password doesn't match. Check it and try again.");
        return;
      }
    }
    dispatch({ type: "UNLOCK_AREA", id: area.id });
    onClose();
  };

  const submit = () => void (locked ? unlock() : lock());
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") submit();
  };

  return (
    <Dialog
      open
      eyebrow="Protect"
      title={locked ? `Unlock “${area.title}”` : `Lock “${area.title}”`}
      width={400}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>
            {locked ? "Unlock area" : "Lock area"}
          </Button>
        </>
      }
    >
      {locked ? (
        area.passwordHash ? (
          <Field label="Password">
            <Input
              autoFocus
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              onKeyDown={onEnter}
            />
          </Field>
        ) : (
          <p style={infoStyle}>
            This area is locked without a password. Unlocking makes it editable again.
          </p>
        )
      ) : (
        <>
          <p style={infoStyle}>
            A locked area can&rsquo;t be edited, moved into, or deleted until it&rsquo;s unlocked.
          </p>
          <Field label="Password (optional)">
            <Input
              autoFocus
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              onKeyDown={onEnter}
            />
          </Field>
          <Field label="Confirm password">
            <Input
              type="password"
              value={confirm}
              onChange={(e) => {
                setConfirm(e.target.value);
                setError(null);
              }}
              onKeyDown={onEnter}
            />
          </Field>
          <Checkbox
            checked={hideContents}
            onChange={(e) => setHideContents(e.target.checked)}
            label="Hide contents while locked"
          />
        </>
      )}
      {error && <p style={errorStyle}>{error}</p>}
    </Dialog>
  );
}

const infoStyle: React.CSSProperties = {
  font: "13px/1.5 var(--font-sans)",
  color: "var(--text-muted)",
  margin: "0 0 4px",
};

const errorStyle: React.CSSProperties = {
  font: "12px/1.4 var(--font-sans)",
  color: "var(--status-error)",
  margin: "8px 0 0",
};
