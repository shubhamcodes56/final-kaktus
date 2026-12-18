export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters: {
    type: 'OBJECT';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const AGENT_FUNCTION_DECLARATIONS: GeminiFunctionDeclaration[] = [
  {
    name: 'emit_tutorial',
    description:
      'Emit a structured circuit/hardware build or edit tutorial for the Openwell Circuit Canvas. Use this whenever creating, modifying, or adding steps, components, wiring, or firmware to a circuit.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: ['NEW_PROJECT', 'UPDATE_CURRENT', 'NEW_TAB', 'MERGE_TAB'],
          description: 'Workspace action: NEW_PROJECT for a fresh project, UPDATE_CURRENT to modify the active tab, NEW_TAB for a new subsystem tab, MERGE_TAB to integrate.',
        },
        project_name: {
          type: 'STRING',
          description: 'Human-readable project or subsystem name.',
        },
        target_tab: {
          type: 'STRING',
          description: 'Target tab name when creating or updating a specific subsystem tab.',
        },
        description: {
          type: 'STRING',
          description: 'Concise engineering summary, purpose, and operating limits.',
        },
        blueprint_svg: {
          type: 'STRING',
          description: 'Optional safe SVG mechanical/layout drawing with labels, axes, and estimated dimensions.',
        },
        steps: {
          type: 'ARRAY',
          description: 'Ordered list of executable engineering steps.',
          items: {
            type: 'OBJECT',
            properties: {
              phase: { type: 'STRING', description: 'Phase label (e.g. Power, Assembly, Wiring, Firmware, Testing).' },
              instruction: { type: 'STRING', description: 'Short imperative step title.' },
              detail: { type: 'STRING', description: 'Exact physical action, part/pin/interface, sequence, engineering reason, units, and assumptions.' },
              verify: { type: 'STRING', description: 'Observable measurement or pass condition.' },
              insert_after_step: { type: 'INTEGER', description: 'Optional 1-based step ordinal after which to insert this step (0 for before first step).' },
              replace_step: { type: 'INTEGER', description: 'Optional 1-based step ordinal to replace in place.' },
              code: { type: 'STRING', description: 'Complete, self-contained firmware source code when this step includes code.' },
              code_language: { type: 'STRING', description: 'Language of code (e.g. ino, cpp, python).' },
              add_components: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    id: { type: 'STRING', description: 'Stable unique component identifier (e.g. uno1, led1).' },
                    type: { type: 'STRING', description: 'Component type (e.g. arduino_uno, esp32, led, resistor, custom_part).' },
                    x: { type: 'NUMBER', description: 'Canvas X coordinate (0..2500).' },
                    y: { type: 'NUMBER', description: 'Canvas Y coordinate (0..2500).' },
                    label: { type: 'STRING' },
                    value: { type: 'STRING' },
                    rotation: { type: 'NUMBER' },
                  },
                  required: ['id', 'type', 'x', 'y'],
                },
              },
              add_wiring: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    from: { type: 'STRING', description: 'Source endpoint in componentId:pin format.' },
                    to: { type: 'STRING', description: 'Destination endpoint in componentId:pin format.' },
                    color: { type: 'STRING', description: 'Wire color (red, black, green, blue, yellow, orange).' },
                    net: { type: 'STRING', description: 'Optional net name.' },
                  },
                  required: ['from', 'to'],
                },
              },
              remove_components: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
              remove_wiring: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
            },
            required: ['instruction', 'detail', 'verify'],
          },
        },
      },
      required: ['action', 'steps'],
    },
  },
  {
    name: 'propose_implementation_plan',
    description:
      'Propose a phased, approval-gated implementation plan for a complex multi-subsystem hardware/engineering project before building.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        summary: { type: 'STRING' },
        assumptions: { type: 'ARRAY', items: { type: 'STRING' } },
        subsystems: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING' },
              purpose: { type: 'STRING' },
              dependencies: { type: 'ARRAY', items: { type: 'STRING' } },
              deliverables: { type: 'ARRAY', items: { type: 'STRING' } },
              acceptance: { type: 'ARRAY', items: { type: 'STRING' } },
            },
            required: ['name', 'purpose'],
          },
        },
        billOfMaterials: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              item: { type: 'STRING' },
              quantity: { type: 'STRING' },
              specification: { type: 'STRING' },
              rationale: { type: 'STRING' },
            },
            required: ['item'],
          },
        },
        calculations: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING' },
              equation: { type: 'STRING' },
              values: { type: 'STRING' },
              result: { type: 'STRING' },
              caveat: { type: 'STRING' },
            },
            required: ['name'],
          },
        },
        risks: { type: 'ARRAY', items: { type: 'STRING' } },
        verification: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['title', 'summary', 'subsystems'],
    },
  },
  {
    name: 'run_terminal_command',
    description:
      'Request execution of a local shell command ONLY when the user explicitly asked to run, build, test, or debug the app or repository in the terminal.',
    parameters: {
      type: 'OBJECT',
      properties: {
        command: { type: 'STRING', description: 'The exact shell command to run.' },
        reason: { type: 'STRING', description: 'Brief reason why this command is needed.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'navigate_step',
    description:
      'Navigate the active circuit canvas to a specific zero-based step index when the user explicitly asks to go to or view a step.',
    parameters: {
      type: 'OBJECT',
      properties: {
        step: { type: 'INTEGER', description: 'Zero-based step index to display.' },
      },
      required: ['step'],
    },
  },
];
