"use client";

import * as React from "react";

import {
  compileShader,
  FRAGMENT_SHADER,
  VERTEX_SHADER,
} from "@/components/marketing/liquid-glass.shaders";

export function WebGlLiquidGlass({
  containerRef,
  mode = "surfaces",
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  mode?: "surfaces" | "actions";
}) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const canHoverQuery = window.matchMedia("(hover: hover)");
    // Touch devices and reduced-motion users keep the existing CSS glass with zero WebGL cost.
    if (reducedMotionQuery.matches || !canHoverQuery.matches) return;

    let initialized = false;
    let disposed = false;
    let cleanupGl: (() => void) | null = null;

    const initGl = (initialEvent?: PointerEvent | FocusEvent) => {
      if (initialized || disposed || reducedMotionQuery.matches) return;
      initialized = true;

      const gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
      });
      if (!gl) return;

      const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      if (!vertexShader || !fragmentShader) {
        if (vertexShader) gl.deleteShader(vertexShader);
        if (fragmentShader) gl.deleteShader(fragmentShader);
        return;
      }

      const program = gl.createProgram();
      if (!program) {
        gl.deleteShader(vertexShader);
        gl.deleteShader(fragmentShader);
        return;
      }
      gl.attachShader(program, vertexShader);
      gl.attachShader(program, fragmentShader);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        gl.deleteShader(vertexShader);
        gl.deleteShader(fragmentShader);
        return;
      }

      const vertexArray = gl.createVertexArray();
      if (!vertexArray) {
        gl.deleteProgram(program);
        gl.deleteShader(vertexShader);
        gl.deleteShader(fragmentShader);
        return;
      }

      const resolutionLocation = gl.getUniformLocation(program, "u_resolution");
      const timeLocation = gl.getUniformLocation(program, "u_time");
      const activeLocation = gl.getUniformLocation(program, "u_active");
      const countLocation = gl.getUniformLocation(program, "u_rect_count");
      const rectsLocation = gl.getUniformLocation(program, "u_rects[0]");
      const actionCountLocation = gl.getUniformLocation(program, "u_action_count");
      const actionRectsLocation = gl.getUniformLocation(program, "u_action_rects[0]");
      const mergeLocation = gl.getUniformLocation(program, "u_merge_progress");
      const mergeActiveLocation = gl.getUniformLocation(program, "u_merge_active");
      const pointerLocation = gl.getUniformLocation(program, "u_pointer");
      const rects = new Float32Array(12);
      const actionRects = new Float32Array(8);
      const surfaces =
        mode === "surfaces"
          ? Array.from(container.querySelectorAll<HTMLElement>("[data-liquid-glass-surface]"))
          : [];
      const actions =
        mode === "actions"
          ? Array.from(container.querySelectorAll<HTMLElement>("[data-liquid-action]"))
          : [];
      const githubAction = mode === "actions" ? (actions[actions.length - 1] ?? null) : null;

      let width = 0;
      let height = 0;
      let rootBounds = container.getBoundingClientRect();
      let githubBounds = githubAction ? githubAction.getBoundingClientRect() : null;
      let cachedCount = 0;
      let cachedActionCount = 0;
      let pointerX = 0.5;
      let pointerY = 0.5;
      let hasPointer = false;
      let hasFocus = false;
      let mergeTarget = 0;
      let mergeProgress = 0;
      let mergeFrom = 0;
      let mergeStartedAt = 0;
      let frameId = 0;
      let contextAvailable = true;

      // Batch all DOM geometry reads here (ResizeObserver / interaction start), never per animation frame.
      const syncLayout = () => {
        rootBounds = container.getBoundingClientRect();
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
        width = Math.max(1, Math.round(rootBounds.width * pixelRatio));
        height = Math.max(1, Math.round(rootBounds.height * pixelRatio));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
          gl.viewport(0, 0, width, height);
        }

        const count = Math.min(surfaces.length, 3);
        cachedCount = count;
        rects.fill(0);
        const invW = 1 / Math.max(rootBounds.width, 1);
        const invH = 1 / Math.max(rootBounds.height, 1);
        for (let i = 0; i < count; i++) {
          const bounds = surfaces[i].getBoundingClientRect();
          const offset = i * 4;
          rects[offset] = (bounds.left - rootBounds.left) * invW;
          rects[offset + 1] = (rootBounds.bottom - bounds.bottom) * invH;
          rects[offset + 2] = bounds.width * invW;
          rects[offset + 3] = bounds.height * invH;
        }

        const actionCount = Math.min(actions.length, 2);
        cachedActionCount = actionCount;
        actionRects.fill(0);
        for (let i = 0; i < actionCount; i++) {
          const bounds = actions[i].getBoundingClientRect();
          const offset = i * 4;
          actionRects[offset] = (bounds.left - rootBounds.left) * invW;
          actionRects[offset + 1] = (rootBounds.bottom - bounds.bottom) * invH;
          actionRects[offset + 2] = bounds.width * invW;
          actionRects[offset + 3] = bounds.height * invH;
        }
        githubBounds = githubAction ? githubAction.getBoundingClientRect() : null;
      };

      const draw = (timestamp: number) => {
        if (!contextAvailable || document.visibilityState === "hidden") {
          frameId = 0;
          return;
        }

        if (mode === "actions" && !reducedMotionQuery.matches) {
          if (mergeStartedAt === 0) {
            mergeProgress = mergeTarget;
          } else {
            const duration = mergeTarget === 1 ? 650 : 360;
            const elapsed = Math.max(0, Math.min(1, (timestamp - mergeStartedAt) / duration));
            const ease = elapsed * elapsed * (3 - 2 * elapsed);
            const bounce =
              mergeTarget === 1 && elapsed >= 0.72
                ? Math.sin(((elapsed - 0.72) / 0.28) * Math.PI) * 0.12
                : 0;
            const progress = Math.min(1.12, ease + bounce);
            mergeProgress = mergeFrom + (mergeTarget - mergeFrom) * progress;
            if (elapsed >= 1) mergeStartedAt = 0;
          }
        } else {
          mergeProgress = 0;
        }

        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);
        gl.bindVertexArray(vertexArray);
        if (resolutionLocation) gl.uniform2f(resolutionLocation, width, height);
        if (timeLocation)
          gl.uniform1f(timeLocation, reducedMotionQuery.matches ? 0 : timestamp * 0.001);
        if (activeLocation) {
          gl.uniform1f(
            activeLocation,
            !reducedMotionQuery.matches && (hasPointer || hasFocus) ? 1 : 0,
          );
        }
        if (countLocation) gl.uniform1i(countLocation, cachedCount);
        if (rectsLocation) gl.uniform4fv(rectsLocation, rects);
        if (actionCountLocation) gl.uniform1i(actionCountLocation, cachedActionCount);
        if (actionRectsLocation) gl.uniform4fv(actionRectsLocation, actionRects);
        if (mergeLocation) gl.uniform1f(mergeLocation, mergeProgress);
        if (mergeActiveLocation) {
          gl.uniform1f(
            mergeActiveLocation,
            mode === "actions" &&
              !reducedMotionQuery.matches &&
              (mergeTarget !== 0 || mergeProgress > 0.001)
              ? 1
              : 0,
          );
        }
        if (pointerLocation) gl.uniform2f(pointerLocation, pointerX, pointerY);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
        frameId = 0;

        if (
          !reducedMotionQuery.matches &&
          (hasPointer || hasFocus || mergeProgress !== mergeTarget)
        ) {
          frameId = window.requestAnimationFrame(draw);
        }
      };

      const requestDraw = () => {
        if (!frameId && document.visibilityState !== "hidden") {
          frameId = window.requestAnimationFrame(draw);
        }
      };

      const startMerge = (target: number) => {
        if (mode !== "actions" || reducedMotionQuery.matches) return;
        mergeFrom = mergeProgress;
        mergeTarget = target;
        mergeStartedAt = performance.now();
      };

      const updatePointer = (event: PointerEvent) => {
        pointerX = Math.min(
          1,
          Math.max(0, (event.clientX - rootBounds.left) / Math.max(rootBounds.width, 1)),
        );
        pointerY = Math.min(
          1,
          Math.max(0, (rootBounds.bottom - event.clientY) / Math.max(rootBounds.height, 1)),
        );
        if (githubBounds) {
          const nearGithub =
            event.clientX >= githubBounds.left - 8 &&
            event.clientX <= githubBounds.right + 8 &&
            event.clientY >= githubBounds.top - 8 &&
            event.clientY <= githubBounds.bottom + 8;
          if (nearGithub && mergeTarget !== 1) {
            startMerge(1);
          } else if (!nearGithub && mergeTarget !== 0) {
            startMerge(0);
          }
        }
        hasPointer = true;
        requestDraw();
      };

      const onPointerEnter = (event: PointerEvent) => {
        syncLayout();
        updatePointer(event);
      };

      const onPointerLeave = () => {
        hasPointer = false;
        if (mergeTarget !== 0) startMerge(0);
        requestDraw();
      };

      const onFocusIn = (event: FocusEvent) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        syncLayout();
        const actionFocus = target.closest("[data-liquid-action]");
        if (mode === "surfaces" && actionFocus) {
          hasFocus = false;
          requestDraw();
          return;
        }
        const bounds = target.getBoundingClientRect();
        pointerX = Math.min(
          1,
          Math.max(
            0,
            (bounds.left + bounds.width / 2 - rootBounds.left) / Math.max(rootBounds.width, 1),
          ),
        );
        pointerY = Math.min(
          1,
          Math.max(
            0,
            (rootBounds.bottom - bounds.top - bounds.height / 2) / Math.max(rootBounds.height, 1),
          ),
        );
        hasFocus = true;
        if (
          mode === "actions" &&
          githubAction &&
          target.closest("[data-liquid-action]") === githubAction
        ) {
          startMerge(1);
        }
        requestDraw();
      };

      const onFocusOut = (event: FocusEvent) => {
        if (event.relatedTarget instanceof Node && container.contains(event.relatedTarget)) return;
        hasFocus = false;
        if (mergeTarget !== 0) startMerge(0);
        requestDraw();
      };

      const onVisibilityChange = () => {
        if (document.visibilityState === "hidden") {
          if (frameId) window.cancelAnimationFrame(frameId);
          frameId = 0;
        } else if (hasPointer || hasFocus || mergeProgress !== mergeTarget) {
          requestDraw();
        }
      };

      const onMotionPreferenceChange = () => {
        if (reducedMotionQuery.matches && frameId) {
          window.cancelAnimationFrame(frameId);
          frameId = 0;
        }
        requestDraw();
      };

      const onContextLost = () => {
        contextAvailable = false;
        delete canvas.dataset.webglReady;
        if (frameId) window.cancelAnimationFrame(frameId);
        frameId = 0;
      };

      const resizeObserver = new ResizeObserver(() => {
        syncLayout();
        if (hasPointer || hasFocus || mergeProgress !== mergeTarget) {
          requestDraw();
        }
      });
      resizeObserver.observe(container);
      surfaces.forEach((surface) => resizeObserver.observe(surface));
      container.addEventListener("pointerenter", onPointerEnter);
      container.addEventListener("pointermove", updatePointer);
      container.addEventListener("pointerleave", onPointerLeave);
      container.addEventListener("focusin", onFocusIn);
      container.addEventListener("focusout", onFocusOut);
      document.addEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.addEventListener("change", onMotionPreferenceChange);
      canvas.addEventListener("webglcontextlost", onContextLost);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      canvas.dataset.webglReady = "true";
      syncLayout();

      if (initialEvent instanceof PointerEvent) {
        updatePointer(initialEvent);
      } else if (initialEvent instanceof FocusEvent) {
        onFocusIn(initialEvent);
      }

      cleanupGl = () => {
        if (frameId) window.cancelAnimationFrame(frameId);
        resizeObserver.disconnect();
        container.removeEventListener("pointerenter", onPointerEnter);
        container.removeEventListener("pointermove", updatePointer);
        container.removeEventListener("pointerleave", onPointerLeave);
        container.removeEventListener("focusin", onFocusIn);
        container.removeEventListener("focusout", onFocusOut);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        reducedMotionQuery.removeEventListener("change", onMotionPreferenceChange);
        canvas.removeEventListener("webglcontextlost", onContextLost);
        delete canvas.dataset.webglReady;
        gl.deleteVertexArray(vertexArray);
        gl.deleteProgram(program);
        gl.deleteShader(vertexShader);
        gl.deleteShader(fragmentShader);
      };
    };

    const handleFirstInteraction = (event: PointerEvent | FocusEvent) => {
      container.removeEventListener("pointerenter", handleFirstInteraction);
      container.removeEventListener("focusin", handleFirstInteraction);
      initGl(event);
    };

    container.addEventListener("pointerenter", handleFirstInteraction, { once: true });
    container.addEventListener("focusin", handleFirstInteraction, { once: true });

    return () => {
      disposed = true;
      container.removeEventListener("pointerenter", handleFirstInteraction);
      container.removeEventListener("focusin", handleFirstInteraction);
      cleanupGl?.();
    };
  }, [containerRef, mode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 size-full ${mode === "actions" ? "z-20" : "z-10"}`}
    />
  );
}
