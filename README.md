# iStudio

iStudio is a Java web application for authoring, compiling, and debugging iPathway impact pathways. It calls `PathwayCompiler` and `PathwayDebugger` directly in the web server JVM; it does not shell out to the CLI.

## Build and run

Requires JDK 17+ and Git. By default, every build fetches the latest `main` branch from `https://github.com/Ttiki/iPathway.git`, compiles those Java sources together with iStudio, and records the source revision in the jar.

```sh
./build.sh
java -jar build/istudio.jar
```

Open http://127.0.0.1:8765.

To build against a local iPathway checkout instead of fetching, use:

```sh
IPATHWAY_DIR=/path/to/iPathway ./build.sh
```

The source editor is the `.path` document. The board supports adding, moving, and connecting blocks. Compiler diagnostics, XML/DOT exports, and debugger commands are handled by iPathway's Java API.
