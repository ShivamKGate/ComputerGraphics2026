# Project 3 Design and Documentation: Shivam Sinay Kharangate

## PRISM: A Fun Chromatic Light Show

Source code: https://github.com/ShivamKGate/ComputerGraphics2026  
Live application: https://shivamkgate.github.io/ComputerGraphics2026/proj3/blink-p3-sample/  
Code files: https://github.com/ShivamKGate/ComputerGraphics2026/tree/main/proj3/blink-p3-sample  

## Design

The idea for this project was a chromatic light and texture show built on Spot the cow and the teapot models, using only native WebGL. I started from the course `blink-p3-sample` starter and layered each level on top of the last: first a textured viewer, then Blinn Phong lighting with a custom stripe texture, then a lighting studio UI, then separate artistic shaders, and finally a timed concert mode that reuses everything from the earlier levels. The title for Level 4 is PRISM, like a light show that moves through color, edges, and energy over a short loop.

The page has a header with the title, my name, a short how-to, and the level tabs. The canvas takes most of the screen. A side panel holds the model dropdown, reset view, and the controls that unlock per level.

### The Controls

| Control | What it does |
| --- | --- |
| Level 0 | Textured Spot viewer with orbit camera |
| Level 1 | Blinn Phong lighting plus a fiery tiger stripe texture |
| Level 2 | Lighting studio: materials, blend, ambient / directional / point / spot |
| Level 3 | Swap separate artistic fragment shaders (facets, wire, waves) |
| Level 4 | Full PRISM concert: timed acts, overlay titles, beat-synced sound |
| Drag | Orbit around the model |
| Shift / right-drag | Pan |
| Wheel | Zoom |
| R or Reset view | Return to the starting camera |
| Model dropdown | Switch between Spot and the Utah teapot |
| Space (Level 4) | Play / pause the show |
| Click canvas (Level 4) | Flash pulse |
| Mouse move (Level 4) | Nudge the moving point light |

**Level 0: textured model viewer**

![Level 0 overview with Spot textured, no lighting yet](screenshots/level0_overview.png)

**Level 1: Blinn-Phong light and custom texture**

![Level 1 Blinn-Phong lighting with fiery tiger stripes](screenshots/level1_light_texture.png)

**Level 2: lighting studio UI**

![Level 2 studio with neon purple tiger palette and light controls](screenshots/level2_lighting_studio.png)

**Level 3: chromatic facets (barycentric)**

![Level 3 chromatic facet shader on Spot](screenshots/level3_facets.png)

**Level 3: neon wireframe (barycentric edges)**

![Level 3 neon wireframe shader on Spot](screenshots/level3_wire.png)

**Level 3: energy waves (time bands)**

![Level 3 energy waves shader on Spot](screenshots/level3_waves.png)

**Level 4: Awakening act**

![Level 4 Awakening act with overlay title and progress](screenshots/level4_awakening.png)

**Level 4: Fracture act**

![Level 4 Fracture act with neon triangle edges](screenshots/level4_fracture.png)

**Level 4: Prism Burst act**

![Level 4 Prism Burst with rainbow lights and texture party](screenshots/level4_prism_burst.png)

## Implementation

Everything was built with HTML, CSS, JavaScript, and WebGL. The main files are `index.html`, `main.js`, and the shaders under `shaders/`. The starter already gave `helpers.js`, `obj-loader.js`, the orbit camera, and Spot / teapot models. I added each level on top instead of rewriting the whole starter.

### Level 0

Level 0 is the starter textured viewer. Spot loads from .obj plus .png, the orbit camera works, and the fragment shader shows the texture (or magenta if UVs are missing). This level proves the pipeline before lighting.

### Level 1: light and texture

Level 1 adds Blinn Phong lighting in `basic.frag`: ambient, directional, and point lights, plus specular controlled by shininess. I also built a procedural fiery tiger stripe texture in JavaScript and blended it with the models' original texture through a uniform. The lighting values for this level are a fixed preset so it always looks like a clear demo of lighting plus custom texture.

### Level 2: lighting studio

Level 2 reuses the same lighting program but exposes the knobs in the side panel: material presets (matte / glossy / metallic), shininess, stripe palette (fiery / neon / coffee), texture blend, and per-light color, intensity, enable, and position for ambient, directional, point, and spot. Spot uses a cone angle with soft inner / outer falloff. The studio is meant to feel like a simple lighting board on top of Level 1.

### Level 3: cool shader effects

Level 3 swaps to separate programs instead of stuffing every look into one fragment shader. Each effect uses `effect.vert` plus its own fragment shader:

- **Chromatic facets:** barycentric coordinates color each triangle corner, with hardness and intensity controls.
- **Neon wireframe:** same barycentric data, but edges glow when any coordinate gets close to zero.
- **Energy waves:** time-based color bands travel across the surface.

The dropdown and parameter rows only show controls for the active effect. Barycentric attributes are attached when the model loads so facets and wire can read per-corner data in the fragment shader.

### Level 4: PRISM light show

Level 4 is a timed 48 second loop that reuses the Level 1 lighting path and the Level 3 effect programs, combining everything into a cool light show! Acts map show time to modes:

| Act | Mode | Feel |
| --- | --- | --- |
| Awakening | lit | lights and texture rise in |
| Chromatic | facets | barycentric facet colors |
| Fracture | wire | neon triangle edges |
| Energy | waves | traveling light bands |
| Prism Burst | lit again | rainbow lights and cycling tiger palettes |
| Finale | montage | short mix then blackout |

While the show runs, the model slowly rotates, lights orbit, the texture palette shifts, and a progress bar plus centered act title sit on the canvas. Web Audio adds a soft pad and beat kicks synced to the pulse (from testing, it seems that on some devices the audio is dimmed down, so it might be minimal). Space toggles play / pause, canvas click flashes, and mouse position nudges the point light. Sound can be muted from the side panel.

## Future Work

Levels 0 through 4 cover the required Graphics-BLINK progression and the PRISM concert stretch. If I had more time, I would add a short scrubber so you can jump to a named act without waiting, and I would polish the finale blackout so the loop restart feels cleaner. I would also like a one-click mute that remembers preference across reloads, and maybe a teapot-only camera framing so the concert looks as strong on the teapot as it does on Spot. Also, I would have wanted to explore any ray tracing capabilities within this project if it suited well, but I wasn't able to fully get around to setting it up properly within this project.

## AI Usage

My AI usage for Levels 0 through 3 was mostly assistance in development. I came in with the PRISM idea and how I wanted each level to build on the previous one, and I used AI to help debug WebGL pieces like Blinn Phong uniforms, texture blend, spot cone falloff, and the barycentric effect shaders. I still decided the design for each level and kept the starter structure intact.

For Level 4 as well, I used AI to combine the previous elements into the time show, as I treated that level as the creative concert stretch with timed choreography, overlay titles, beat-synced audio, and stronger light motion. I directed how I wanted the acts to feel (Awakening, Fracture, Energy, Prism Burst), and used AI to help wire the show loop, audio graph, and UI polish so Level 4 felt like a real light show instead of only a timeline of shader swaps.
