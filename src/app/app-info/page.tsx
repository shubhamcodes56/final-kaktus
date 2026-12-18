'use client';

import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { SiteHeader } from '@/components/brand/SiteHeader';

export default function AppInfoPage() {
  const { user } = useAuth();
  return (
    <div className="min-h-screen bg-canvas text-ink font-sans ">
      
      <SiteHeader />

      {/* Main Content */}
      <main className="pt-32 pb-24 px-6 md:px-12 max-w-5xl mx-auto">
        <div className="mb-16">
          <h1 className="text-5xl md:text-7xl font-display font-extralight tracking-[-0.02em] mb-6">Deep Dive into Openwell Core.</h1>
          <p className="text-xl text-muted leading-relaxed max-w-3xl">
            Openwell isn't just a drawing tool; it's an Omniscient Hardware AGI. Here is a detailed look at the technology powering the platform.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-16">
          <div>
            <h2 className="text-2xl font-bold mb-4">Physics-First Wiring Engine</h2>
            <p className="text-muted leading-relaxed mb-4">
              When Openwell connects a wire, it doesn't just draw a line. It calculates the voltage drop, current limits, and logic level compatibility. If you try to connect a 5V sensor to a 3.3V ESP32 pin, the engine will automatically inject a logic level shifter or voltage divider.
            </p>
            <p className="text-muted leading-relaxed">
              Every connection is verified against real-world physics, ensuring that your circuits won't burn out when built physically.
            </p>
          </div>

          <div>
            <h2 className="text-2xl font-bold mb-4">Omniscient AGI</h2>
            <p className="text-muted leading-relaxed mb-4">
              The AI model embedded in Openwell has been trained on thousands of datasheets, schematics, and industry-standard engineering practices. 
            </p>
            <p className="text-muted leading-relaxed">
              Whether you need to know the stall current of an MG996R servo or the I2C pull-up resistor requirements for a 400kHz bus, the AGI knows it and applies it automatically.
            </p>
          </div>

          <div>
            <h2 className="text-2xl font-bold mb-4">Multi-Tab Architecture</h2>
            <p className="text-muted leading-relaxed mb-4">
              Hardware projects get messy. Openwell allows you to split massive projects (like a humanoid robot) into isolated subsystems (e.g., Left Arm, Right Leg, Head). 
            </p>
            <p className="text-muted leading-relaxed">
              The AI shares context across all tabs. If you used PWM channel 0 in Tab A, it knows to use PWM channel 1 in Tab B, preventing hardware conflicts globally.
            </p>
          </div>

          <div>
            <h2 className="text-2xl font-bold mb-4">Instant Firmware Compilation</h2>
            <p className="text-muted leading-relaxed mb-4">
              Drawing the circuit is only half the battle. Openwell generates production-ready C++ firmware specifically tailored to the pins and components it just wired.
            </p>
            <p className="text-muted leading-relaxed">
              The built-in terminal allows you to interact with the simulated hardware, testing logic without waiting for physical parts to arrive.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
