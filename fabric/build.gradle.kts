plugins {
    id("fabric-loom") version "1.8.12"
    id("maven-publish")
}

group = "com.minecraftmcp"
version = "0.3.0"

base {
    archivesName.set("minecraft-mcp-fabric-1.21.1")
}

repositories {
    mavenCentral()
    maven("https://maven.fabricmc.net/")
}

val minecraftVersion: String by project
val loaderVersion: String by project
val fabricVersion: String by project

dependencies {
    minecraft("com.mojang:minecraft:$minecraftVersion")
    mappings(loom.officialMojangMappings())
    modImplementation("net.fabricmc:fabric-loader:$loaderVersion")
    modImplementation("net.fabricmc.fabric-api:fabric-api:$fabricVersion")
}

sourceSets {
    main {
        java.srcDirs("src/main/java", "../common/src/main/java")
        resources.srcDir("../common/src/main/resources")
    }
}

tasks.processResources {
    inputs.property("version", project.version)
    filesMatching("fabric.mod.json") {
        expand("version" to project.version)
    }
}

java {
    toolchain.languageVersion.set(JavaLanguageVersion.of(21))
}

tasks.withType<JavaCompile>().configureEach {
    options.release.set(21)
    options.encoding = "UTF-8"
}

tasks.withType<AbstractArchiveTask>().configureEach {
    isPreserveFileTimestamps = false
    isReproducibleFileOrder = true
}

tasks.jar {
    from(file("../LICENSE")) {
        rename { "LICENSE" }
    }
}

loom {
    // Remap both client and common selectors in bytecode. A shared mixin descriptor
    // otherwise receives only the main source set's annotation-processor refmap.
    mixin { useLegacyMixinAp.set(false) }
    splitEnvironmentSourceSets()
    mods {
        create("minecraft_mcp") {
            sourceSet(sourceSets.main.get())
            sourceSet(sourceSets.getByName("client"))
        }
    }
}

sourceSets.getByName("client").java.srcDir("../common/src/client/java")

publishing {
    publications {
        create<MavenPublication>("mavenJava") {
            from(components["java"])
        }
    }
}
