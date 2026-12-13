import { useEffect, useState, type ButtonHTMLAttributes } from "react";

type ButtonEvents = ButtonHTMLAttributes<HTMLButtonElement>;

/** Keep persistent selection, keyboard focus and transient input feedback independent. */
export function useButtonFeedback(props: ButtonEvents) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    if (props.disabled) {
      setPressed(false);
      setHovered(false);
      setFocused(false);
    }
  }, [props.disabled]);

  useEffect(() => {
    if (!pressed) return;
    const release = () => setPressed(false);
    window.addEventListener("blur", release);
    return () => window.removeEventListener("blur", release);
  }, [pressed]);

  const events = {
    onPointerEnter(event) {
      setHovered(!props.disabled && event.pointerType !== "touch");
      props.onPointerEnter?.(event);
    },
    onPointerLeave(event) {
      setHovered(false);
      setPressed(false);
      props.onPointerLeave?.(event);
    },
    onMouseEnter: props.onMouseEnter,
    onMouseLeave: props.onMouseLeave,
    onFocus(event) {
      setFocused(event.currentTarget.matches(":focus-visible"));
      props.onFocus?.(event);
    },
    onBlur(event) {
      setFocused(false);
      setPressed(false);
      props.onBlur?.(event);
    },
    onPointerDown(event) {
      if (!props.disabled && event.isPrimary && event.button === 0) setPressed(true);
      props.onPointerDown?.(event);
    },
    onPointerUp(event) {
      setPressed(false);
      props.onPointerUp?.(event);
    },
    onPointerCancel(event) {
      setHovered(false);
      setPressed(false);
      props.onPointerCancel?.(event);
    },
    onLostPointerCapture(event) {
      setPressed(false);
      props.onLostPointerCapture?.(event);
    },
    onKeyDown(event) {
      props.onKeyDown?.(event);
      if (!event.defaultPrevented && (event.key === " " || event.key === "Enter")) setPressed(true);
    },
    onKeyUp(event) {
      if (event.key === " " || event.key === "Enter") setPressed(false);
      props.onKeyUp?.(event);
    },
  } satisfies ButtonEvents;

  return { hovered, focused, pressed, events };
}
