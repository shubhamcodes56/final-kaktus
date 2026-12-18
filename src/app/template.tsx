"use client";

import { motion } from "framer-motion";

// Opacity only: a transform here would break position:fixed layers (mascot, deck).
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="flex flex-col flex-1 h-full w-full"
    >
      {children}
    </motion.div>
  );
}
