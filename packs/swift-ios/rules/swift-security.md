---
paths:
  - "**/*.swift"
  - "**/Package.swift"
---
<!-- Adapted from ECC (MIT, Copyright (c) 2026 Affaan Mustafa): rules/swift/security.md -->
# Swift Security

> This file extends the security section of the common coding-style rules with Swift specific content.

## Secret Management

- Use **Keychain Services** for sensitive data (tokens, passwords, keys) — never `UserDefaults`
- Values from `.xcconfig` files end up in the app bundle: use them for configuration, and keep real secrets on your server
- Never hardcode secrets in source — decompilation tools extract them trivially

```swift
// Server-side Swift and command-line tools; a shipped app has no such variable
let apiKey = ProcessInfo.processInfo.environment["API_KEY"]
guard let apiKey, !apiKey.isEmpty else {
    fatalError("API_KEY not configured")
}
```

## Transport Security

- App Transport Security (ATS) is enforced by default — do not disable it
- Use certificate pinning for critical endpoints
- Validate all server certificates

## Input Validation

- Sanitize all user input before display to prevent injection
- Use `URL(string:)` with validation rather than force-unwrapping
- Validate data from external sources (APIs, deep links, pasteboard) before processing
