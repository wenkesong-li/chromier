#import <Cocoa/Cocoa.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>

// This function only runs on a blocking worker. Never prompt for permission on refresh.
int previewPermission(int request) {
    if (@available(macOS 14.0, *)) {
        if (CGPreflightScreenCaptureAccess()) return 1;
        return request && CGRequestScreenCaptureAccess() ? 1 : 0;
    }
    return -1;
}

char *chromePreview(int pid) {
    @autoreleasepool {
        if (@available(macOS 14.0, *)) {
            if (pid <= 0 || !CGPreflightScreenCaptureAccess()) return NULL;
            dispatch_semaphore_t done = dispatch_semaphore_create(0);
            __block NSString *output = nil;
            [SCShareableContent getShareableContentExcludingDesktopWindows:YES onScreenWindowsOnly:YES
              completionHandler:^(SCShareableContent *content, NSError *error) {
                if (error) { dispatch_semaphore_signal(done); return; }
                SCWindow *target = nil;
                for (SCWindow *w in content.windows) {
                    if (w.owningApplication.processID == pid &&
                        [w.owningApplication.bundleIdentifier isEqualToString:@"com.google.Chrome"] &&
                        w.windowLayer == 0 && w.frame.size.width >= 320 && w.frame.size.height >= 200) {
                        target = w; break;
                    }
                }
                if (!target) { dispatch_semaphore_signal(done); return; }
                SCContentFilter *filter = [[SCContentFilter alloc] initWithDesktopIndependentWindow:target];
                SCStreamConfiguration *config = [SCStreamConfiguration new];
                config.width = 720;
                config.height = MIN(1080, round(720 * target.frame.size.height / target.frame.size.width));
                config.showsCursor = NO;
                config.ignoreShadowsSingleWindow = YES;
                [SCScreenshotManager captureImageWithFilter:filter configuration:config
                  completionHandler:^(CGImageRef image, NSError *err) {
                    if (image && !err) {
                        NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithCGImage:image];
                        NSData *jpeg = [rep representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor:@0.76}];
                        output = [jpeg base64EncodedStringWithOptions:0];
                    }
                    dispatch_semaphore_signal(done);
                }];
            }];
            if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC)) == 0 && output.length) {
                return strdup(output.UTF8String);
            }
        }
        return NULL;
    }
}
