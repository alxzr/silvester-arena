import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "de.silvesterarena.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "de.silvesterarena.tv"
        minSdk = 26
        targetSdk = 35
        versionCode = 11
        versionName = "3.0.0"
    }

    // Release-Schlüssel: android-tv/keystore.properties (nicht im Repo) nennt storeFile, storePassword,
    // keyAlias, keyPassword. Fehlt die Datei, wird mit dem Debug-Schlüssel des Rechners signiert –
    // so ein APK lässt sich NICHT über eine mit dem Release-Schlüssel signierte Version installieren.
    val keystoreProps = Properties().apply {
        val f = rootProject.file("keystore.properties")
        if (f.exists()) f.inputStream().use { load(it) }
    }
    val hasReleaseKey = keystoreProps.getProperty("storeFile")?.let { rootProject.file(it).exists() } == true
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
            signingConfig = signingConfigs.getByName(if (hasReleaseKey) "release" else "debug")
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
