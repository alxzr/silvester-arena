import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val hasReleaseKey = keystoreProps.getProperty("storeFile")?.let { rootProject.file(it).exists() } == true

android {
    namespace = "de.silvesterarena.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "de.silvesterarena.tv"
        minSdk = 26
        targetSdk = 35
        versionCode = 13
        versionName = "3.1.0"
    }

    // Release-Schlüssel: android-tv/keystore.properties (nicht im Repo) nennt storeFile, storePassword,
    // keyAlias, keyPassword. Fehlt die Datei oder der Keystore, bricht der Release-Build ab (siehe unten) –
    // ein mit einem anderen Schlüssel signiertes APK ließe sich NICHT über die installierte Version installieren.
    // Debug-Builds sind davon nicht betroffen. Vor dem Release: npm run release-check.
    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseKey) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources {
            excludes += setOf("META-INF/INDEX.LIST", "META-INF/io.netty.versions.properties", "META-INF/*.kotlin_module")
        }
    }
}

// Kein Release ohne Release-Schlüssel – früher wurde hier still mit dem Debug-Schlüssel signiert.
tasks.matching { it.name in setOf("preReleaseBuild", "packageRelease", "signReleaseBundle") }.configureEach {
    doFirst {
        if (!hasReleaseKey) {
            throw GradleException(
                "Release-Schlüssel fehlt: android-tv/keystore.properties und der dort genannte Keystore werden gebraucht " +
                    "(nicht im Repo – aus der Sicherung zurückholen). Ohne ihn ließe sich das APK nicht über die installierte " +
                    "Version installieren. Debug-Builds (assembleDebug) gehen weiterhin.",
            )
        }
    }
}

// Die Web-Oberfläche (../../web) wird bei jedem Build in die App-Assets kopiert.
val copyWeb by tasks.registering(Sync::class) {
    from(rootProject.file("../web"))
    into(layout.projectDirectory.dir("src/main/assets/web"))
    exclude("dev/**")
}
tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    val ktor = "2.3.12"
    implementation("io.ktor:ktor-server-core:$ktor")
    implementation("io.ktor:ktor-server-cio:$ktor")
    implementation("io.ktor:ktor-server-websockets:$ktor")
    implementation("org.slf4j:slf4j-nop:2.0.16")
    implementation("androidx.core:core-ktx:1.13.1")

    // JVM-Test des Relay-Protokolls (org.json ist in android.jar nur ein Stub)
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    testImplementation("io.ktor:ktor-client-cio:$ktor")
    testImplementation("io.ktor:ktor-client-websockets:$ktor")
}
