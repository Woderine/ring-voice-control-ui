# Ring Voice Control UI

A React + TypeScript interface for controlling a magnetic levitation device through directional commands, rotation actions, voice interaction, audio-driven motion, and Bluetooth Low Energy communication.

This folder is a sanitized public-ready version of the original development workspace. Sensitive files such as private keys, local certificates, real API keys, and hard-coded internal network addresses have been removed or replaced with configurable environment variables so the project can be shared on GitHub as a portfolio repository.

## Overview

This project explores a multimodal control experience for a physical device. Instead of relying on a single input method, the interface combines:

- direct UI controls for movement and rotation
- Web Bluetooth communication for device connectivity
- speech-to-text and text-to-speech service integration
- LLM-based translation from natural language into device commands
- music-driven control logic based on audio analysis in the browser

The result is a browser-based control panel that can act as both a practical experiment interface and a strong showcase project for frontend engineering, device interaction, and real-time media processing.

## Key Features

- Circular control interface for directional bias adjustment and rotation commands
- BLE communication flow for connecting to a compatible device and sending UART-style command payloads
- Voice command pipeline that can capture speech, translate intent into device instructions, and provide spoken feedback
- Audio analysis mode that maps sound characteristics such as amplitude and frequency to control values
- Configurable runtime endpoints for ASR, TTS, LLM, and device host integration
- Browser-side persistence for API key input through `localStorage`

## What This Project Demonstrates

- Building a responsive interaction-heavy UI with React and TypeScript
- Integrating browser APIs such as Web Bluetooth and Web Audio
- Managing real-time device control flows in the frontend
- Translating natural language into structured command output
- Designing a portfolio-ready application that bridges software and hardware

## Tech Stack

- React 19
- TypeScript
- Vite
- Tailwind CSS 4
- Framer Motion
- Web Bluetooth API
- Web Audio API

## Project Structure

```text
public-github/
├── public/
│   └── tts-worklet-processor.js
├── src/
│   ├── App.tsx
│   ├── bluetooth.d.ts
│   ├── index.css
│   └── main.tsx
├── .env.example
├── .gitignore
├── eslint.config.js
├── index.html
├── package.json
├── postcss.config.mjs
├── tsconfig*.json
└── vite.config.ts
```

## Local Development

Install dependencies and start the dev server:

```bash
npm install
cp .env.example .env.local
npm run dev
```

The development server runs on:

```text
http://localhost:5174
```

To create a production build:

```bash
npm run build
```

## Environment Variables

Create a `.env.local` file based on `.env.example` and configure the services you want to use.

```bash
VITE_LLM_API_KEY=
VITE_LLM_URL=https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions
VITE_LLM_MODEL=qwen-plus
VITE_DEVICE_HOST=localhost
VITE_ASR_WS=ws://localhost:27001/ws/transcribe
VITE_TTS_WS=ws://localhost:28001/ws/tts
VITE_BLE_DEVICE_NAME=Mag_Lev
```

Variable reference:

- `VITE_LLM_API_KEY`: API key for the language model service used to translate voice text into device commands
- `VITE_LLM_URL`: endpoint for an OpenAI-compatible or compatible-style chat completion API
- `VITE_LLM_MODEL`: model name sent to the LLM endpoint
- `VITE_DEVICE_HOST`: fallback hostname used to assemble default ASR and TTS WebSocket URLs
- `VITE_ASR_WS`: full WebSocket URL for speech-to-text
- `VITE_TTS_WS`: full WebSocket URL for text-to-speech
- `VITE_BLE_DEVICE_NAME`: Bluetooth device name used in the connection prompt

The API key can also be entered through the UI settings panel and will be stored locally in the browser.

## Notes on Hardware and Services

This repository contains the frontend only. A full end-to-end demo depends on access to:

- a compatible BLE device using the expected UART-like characteristics
- an ASR WebSocket service
- a TTS WebSocket service
- an LLM endpoint for translating natural language to structured commands

Without those services, the project still works well as a frontend portfolio piece, but some runtime features cannot be fully exercised.

## Public Repository Preparation

The public version was intentionally cleaned up before publication:

- removed private certificates and key files
- excluded `.env.local`, build output, and dependency directories from version control
- replaced hard-coded internal addresses with environment-based configuration
- preserved the main interaction logic, Bluetooth flow, and audio-processing behavior for demonstration purposes

## Portfolio / Resume Use

This project is suitable for showcasing skills in:

- frontend application architecture
- browser API integration
- real-time control interfaces
- human-computer interaction
- multimodal input systems

Example resume description:

> Built a React and TypeScript interface for a magnetic levitation control system, integrating Web Bluetooth, speech workflows, LLM-based command translation, and browser-side audio analysis for real-time device interaction.

## Disclaimer

This repository is intended as a public-facing project snapshot. Some device-specific behavior depends on external hardware and backend services that are not included in this folder.
