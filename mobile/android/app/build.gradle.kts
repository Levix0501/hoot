import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "dev.hootcode.mobile"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.hootcode.mobile"
        minSdk = 29
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlin {
        compilerOptions {
            jvmTarget.set(JvmTarget.JVM_17)
        }
    }

    buildFeatures {
        compose = true
        buildConfig = false
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    lint {
        abortOnError = false
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.zxing.core)
    // The Android archive carries JNA's native dispatch for each ABI.
    implementation("net.java.dev.jna:jna:5.15.0@aar")

    testImplementation(libs.junit)
}

// The generated cleaner uses java.lang.ref.Cleaner when present, which lint
// flags on the branch older Androids never take. This suppresses it in the
// generated file before each build; regenerating the bindings re-applies it.
val patchUniffiBindings by tasks.registering {
    val source = layout.projectDirectory.file(
        "src/main/java/dev/hootcode/mobile/uniffi/hoot_mobile_core.kt",
    ).asFile
    doLast {
        if (!source.exists()) {
            throw GradleException("Missing UniFFI bindings: run scripts/build-android-core.sh first")
        }
        var text = source.readText()
        val original = text
        // The generated cleaner uses java.lang.ref.Cleaner when present, guarded by reflection;
        // lint flags the API 33 call in the unused-on-old-Android branch.
        if (!text.contains("\"NewApi\"")) {
            text = text.replace(
                "@file:Suppress(\"NAME_SHADOWING\")",
                "@file:Suppress(\"NAME_SHADOWING\", \"NewApi\")",
            )
        }
        if (text != original) source.writeText(text)
    }
}
tasks.named("preBuild") { dependsOn(patchUniffiBindings) }
