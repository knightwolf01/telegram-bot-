import 'dotenv/config';
import axios from 'axios';

export async function findNearbyHospitals(latitude, longitude, radius = 5000) {
  console.log(`Searching hospitals near: ${latitude}, ${longitude}`);
  const overpassUrl = 'https://overpass-api.de/api/interpreter';
  const query = `
    [out:json];
    node
      ["amenity"="hospital"]
      (around:${radius},${latitude},${longitude});
    out body;
  `;

  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded'
  };

  const body = `data=${encodeURIComponent(query)}`;

  try {
    const response = await axios.post(overpassUrl, body, { headers });
    const data = response.data;

    if (!data.elements || data.elements.length === 0) {
      console.warn('No hospitals found in the specified area.');
      return [];
    }

    const hospitals = data.elements.map(element => ({
      name: element.tags?.name || 'Unnamed Hospital',
      latitude: element.lat,
      longitude: element.lon
    }));

    return hospitals;

  } catch (error) {
    console.error('Error searching for nearby hospitals:', error);

    if (axios.isAxiosError(error) && error.response) {
      console.error('Overpass API HTTP error:', error.response.status, error.response.data);
    }

    return null;
  }
}