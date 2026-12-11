/** @file Set up browser geolocation and handle searching by it. */

(() => {
  const goToLocationPage = (latitude, longitude) => {
    // Submit the form, so we get the same behavior regardless of how we end up
    // navigating to the location page.
    const form = document.querySelector("form[data-location-search]");
    form.setAttribute("action", `/forecast/point/${latitude}/${longitude}`);

    form.submit();
  };

  const removeBrowserLocationButtons = (buttons) => {
    // make a copy and reverse so we don't accidentally clobber ourselves.
    Array.from(buttons)
      .reverse()
      .forEach((button) => {
        if (button) {
          const sibling = button.previousElementSibling;
          if (sibling) {
            sibling.remove();
          }
          button.remove();
        }
      });
  };

  const setupBrowserGeolocation = async () => {
    // There can be multiple buttons used for selecting the browser location.
    // For example, one can be hidden away in the nav bar while another is
    // present lower down on the page. Be sure to add the behavior to
    // all buttons
    const buttons = document.querySelectorAll(
      "button.weathergov-use-browser-location",
    );

    // If the browser does not support the geolocation API, just bail out. Take
    // the "use my location" button away too. Also bop out if we don't have a
    // button for some reason. Just being safe.
    if (!navigator.geolocation) {
      removeBrowserLocationButtons(buttons);
      return;
    }

    // Whether we should independently prompt the user prior to asking the browser
    // for their location. IF we can detect existing permissions AND the user has
    // not already granted or denied us, THEN we should prompt first. If we can't
    // detect existing permissions, don't prompt because otherwise we end up
    // putting up our prompt for that user every time they try to use their
    // location.
    let permissionStatus = null;

    if (navigator.permissions) {
      try {
        // Query for geolocation permissions.
        const status = await navigator.permissions.query({
          name: "geolocation",
        });

        // If the user has already denied location, we can go ahead and bail out.
        // Changing browser settings is not detectable within the page, so they'll
        // have to reload to get the option back anyway.
        //
        // Might need to reconsider this. It might be preferable to leave the
        // button and show users a popup. There are several reasons we might get
        // the "denied" state:
        //
        // 1. The web browser does not have permission from the operating system.
        // 2. The web browser is configured to deny permission by default.
        // 3. The user has denied access to our site in particular.
        //
        // In cases 1 and 2, users may not be aware of their settings. If we show
        // the button and then popup a message when they click it letting them
        // know they need to change their browser settings, maybe that's useful.
        // The immediate drawback I can think of is we have no way of knowing
        // whether it's a browser setting or an operating system setting, so we
        // can't give them any more helpful advice than "check your settings."
        //
        // In case 3, however, we should just leave the user alone. They have
        // already said no, and that should be the end of it.
        //
        // Key important takeaway, though, is that "denied" means all of those
        // things and it is impossible for us to know which.
        if (status.state === "denied") {
          removeBrowserLocationButtons(buttons);
          return;
        }

        // If the user has not denied us permission, then we should show our own
        // prompt if the user has not yet granted us permission.
        permissionStatus = status;
      } catch (_) {
        // An exception in the permissions API likely indicates that the specific
        // attribute we queried for isn't available. That doesn't mean the feature
        // doesn't exist, though, so we should continue as if the permissions API
        // doesn't exist at all and not use our prompt.
      }
    }

    const buttonHandler = async (e) => {
      // Stop any other event behavior, in case our button is inside a form
      // or something.
      e.preventDefault();
      e.stopPropagation();

      let proceed = true;

      // Map searches recenter the map instead of navigating
      const mapSearch = e.currentTarget.closest("[data-location-search-map]");

      // If location is available and we know that the user has neither denied or
      // granted us permission to use it, we will let them know before asking for
      // it. It's kind of a double-opt-in.
      if (permissionStatus?.state === "prompt") {
        const text = gettext("js.location-search.prompt.user-consent.01");
        proceed = window.confirm(text);
      }

      // If we don't know about the permission, we were already approved to use
      // it, or the user has signaled that we can ask for it... ask for it!
      if (proceed) {
        // Show the loader animation, if available
        if (!mapSearch) {
          window.dispatchEvent(
            new CustomEvent("wx-show-navigation-loader", {
              detail: { id: e.currentTarget.getAttribute("id") },
            }),
          );
        }

        navigator.geolocation.getCurrentPosition(
          // Success callback
          ({ coords: { latitude, longitude } }) => {
            // Scale down the precision on these.
            const lat = Math.round(latitude * 1_000) / 1_000;
            const long = Math.round(longitude * 1_000) / 1_000;

            if (mapSearch) {
              window.dispatchEvent(
                new CustomEvent("wx-map-location", {
                  detail: { lat, lon: long },
                }),
              );
              return;
            }

            // And navigate away!
            goToLocationPage(lat, long);
          },
          // Error callback
          ({ code, message }) => {
            if (code > 1) {
              // There was a problem getting the user's location. They allowed it,
              // but the browser gave us an error.
              // (Error code 1 is for when the user denies access to location, so
              // for our purposes, that is not an error.)

              const alertText = interpolate(
                gettext("js.location-search.alert.geolocation-error.01"),
                [message],
              );
              alert(alertText);
            }
          },
        );
      }
    };

    Array.from(buttons).forEach((button) => {
      button.addEventListener("click", buttonHandler);
    });
  };
  setupBrowserGeolocation();
})();
