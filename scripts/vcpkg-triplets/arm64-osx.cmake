# Overlay for vcpkg's built-in arm64-osx triplet.
# Pin VCPKG_OSX_DEPLOYMENT_TARGET to match bundle.macOS.minimumSystemVersion
# in apps/desktop/src-tauri/tauri.conf.json so static libs target macOS 11.0
# even when built on newer macOS runners.
set(VCPKG_TARGET_ARCHITECTURE arm64)
set(VCPKG_CRT_LINKAGE dynamic)
set(VCPKG_LIBRARY_LINKAGE static)

set(VCPKG_CMAKE_SYSTEM_NAME Darwin)
set(VCPKG_OSX_ARCHITECTURES arm64)
set(VCPKG_OSX_DEPLOYMENT_TARGET "11.0")
