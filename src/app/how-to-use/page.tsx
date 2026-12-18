'use client';

import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { SiteHeader } from '@/components/brand/SiteHeader';

export default function HowToUsePage() {
  const { user } = useAuth();
  return (
    <div className="min-h-screen bg-canvas text-ink font-sans ">
      
      <SiteHeader />

      {/* Main Content */}
      <main className="pt-32 pb-24 px-6 md:px-12 max-w-4xl mx-auto">
        <div className="mb-16">
          <h1 className="text-5xl md:text-7xl font-display font-extralight tracking-[-0.02em] mb-6">How to Use Openwell.</h1>
          <p className="text-xl text-muted leading-relaxed max-w-2xl">
            A step-by-step guide to designing, wiring, and simulating hardware inside the Openwell IDE.
          </p>
        </div>

        <div className="space-y-16 flex flex-col">
          
          <div className="flex gap-6">
            <div className="w-12 h-12 rounded-full bg-surface-2 flex items-center justify-center font-bold text-xl flex-shrink-0">1</div>
            <div>
              <h2 className="text-3xl font-bold mb-4">Initialize a Workspace</h2>
              <p className="text-muted leading-relaxed mb-4">
                Click on the <strong>Enter Workspace</strong> button from the homepage. This will launch the Openwell IDE. You will see a blank canvas in the center, a chat pane on the left, and a terminal at the bottom.
              </p>
              <div className="p-4 bg-surface border border-line rounded-xl font-mono text-sm text-muted">
                Tip: Use the "+" icon in the tab bar to create multiple subsystems for larger projects.
              </div>
            </div>
          </div>

          <div className="flex gap-6">
            <div className="w-12 h-12 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center font-bold text-xl flex-shrink-0">2</div>
            <div>
              <h2 className="text-3xl font-bold mb-4">Chat with the Engineering AGI</h2>
              <p className="text-muted leading-relaxed mb-4">
                Use the left sidebar to describe your project. You can write in English, Hindi, or Hinglish. 
              </p>
              <p className="text-muted leading-relaxed mb-4">
                Example prompt: <em>"Mujhe ek weather station banana hai using ESP32 aur DHT22 sensor, aur usme ek OLED display bhi lagao."</em>
              </p>
              <p className="text-muted leading-relaxed">
                The AI will process your request, select the correct components, and begin generating a step-by-step assembly tutorial.
              </p>
            </div>
          </div>

          <div className="flex gap-6">
            <div className="w-12 h-12 rounded-full bg-accent-soft text-accent flex items-center justify-center font-bold text-xl flex-shrink-0">3</div>
            <div>
              <h2 className="text-3xl font-bold mb-4">Observe the Canvas</h2>
              <p className="text-muted leading-relaxed mb-4">
                As the AI replies, you will see components magically appear on the visual canvas. The AI will physically route wires (VCC, GND, SDA, SCL) and place them exactly where they need to go.
              </p>
              <p className="text-muted leading-relaxed">
                You can drag to pan and use the scroll wheel to zoom in on specific microcontroller pins.
              </p>
            </div>
          </div>

          <div className="flex gap-6">
            <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-xl flex-shrink-0">4</div>
            <div>
              <h2 className="text-3xl font-bold mb-4">Simulate in the Terminal</h2>
              <p className="text-muted leading-relaxed mb-4">
                Once wiring is complete, open the Terminal tab at the bottom. The AI will output the exact C++/Arduino code required.
              </p>
              <p className="text-muted leading-relaxed">
                You can compile the code virtually and view simulated serial outputs to ensure the logic works perfectly before purchasing real hardware.
              </p>
            </div>
          </div>

        </div>
      </main>

    </div>
  );
}
