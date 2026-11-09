"use client"

import { useEffect, useRef } from "react"

// The home page hero's moving colour field: a slow, soft gradient in the
// brand's navy, blue, teal and cyan, drawn by one small WebGL shader with no
// library behind it. It is decoration, so it gives way at every turn:
//   - no WebGL: nothing is drawn and the hero's own background shows;
//   - "reduce motion": one still frame;
//   - off screen or in a background tab: it stops drawing;
//   - drawn at most at 1x pixel density, since a blur gains nothing from more.

const VERTEX = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }
`

const FRAGMENT = `
precision mediump float;
uniform vec2 res;
uniform float t;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.0; a *= 0.5; }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / res;
  vec2 p = uv * vec2(res.x / res.y, 1.0) * 1.6;
  float s = t * 0.04;
  vec2 q = vec2(fbm(p + s), fbm(p + vec2(5.2, 1.3) - s));
  float f = fbm(p + 2.0 * q + vec2(s * 0.7, -s));

  vec3 navy = vec3(0.039, 0.086, 0.149);
  vec3 blue = vec3(0.039, 0.365, 0.761);
  vec3 teal = vec3(0.059, 0.710, 0.682);
  vec3 cyan = vec3(0.133, 0.788, 1.0);

  vec3 c = mix(navy, blue, smoothstep(0.25, 0.85, f));
  c = mix(c, teal, smoothstep(0.55, 1.0, q.x) * 0.55);
  c = mix(c, cyan, smoothstep(0.7, 1.05, q.y * f + 0.25) * 0.35);
  // Darker to the left, where the headline sits, and towards the bottom.
  c *= mix(0.45, 1.0, smoothstep(0.0, 0.75, uv.x)) * mix(0.7, 1.0, uv.y);
  gl_FragColor = vec4(c, 1.0);
}
`

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
}

export default function HeroShader({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const gl = canvas?.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" })
    if (!canvas || !gl) return

    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX)
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl.createProgram()
    if (!vs || !fs || !program) return
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    gl.useProgram(program)

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(program, "p")
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    const res = gl.getUniformLocation(program, "res")
    const time = gl.getUniformLocation(program, "t")

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const started = performance.now()
    let frame = 0
    let visible = true

    const resize = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth))
      const h = Math.max(1, Math.round(canvas.clientHeight))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
      }
    }
    const draw = (now: number) => {
      resize()
      gl.uniform2f(res, canvas.width, canvas.height)
      gl.uniform1f(time, still ? 12 : (now - started) / 1000 + 12)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      canvas.style.opacity = "1"
    }
    const loop = (now: number) => {
      draw(now)
      frame = visible && !document.hidden ? requestAnimationFrame(loop) : 0
    }
    const wake = () => {
      if (!still && !frame && visible && !document.hidden) frame = requestAnimationFrame(loop)
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      wake()
    })
    observer.observe(canvas)
    const onResize = () => (still ? draw(performance.now()) : undefined)
    window.addEventListener("resize", onResize)
    document.addEventListener("visibilitychange", wake)
    if (still) draw(performance.now())
    else wake()

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener("resize", onResize)
      document.removeEventListener("visibilitychange", wake)
      gl.getExtension("WEBGL_lose_context")?.loseContext()
    }
  }, [])

  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none opacity-0 transition-opacity duration-1000 ${className}`} />
}
